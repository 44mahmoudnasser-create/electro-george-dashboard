-- ============================================================
-- 064 — إصلاح تسجيل مسار الصاج
-- المشكلة: الدوال كانت بتشتغل بصلاحيات المستخدم، و RLS بيمنع الكتابة على
-- wo_item_substages / wo_substage_log / wo_production_items.
-- الحل: security definer مع فحص صريح (المدير أو قسم الصاج) جوه الدالة.
-- الكتابة المباشرة على الجداول لسه مقفولة. Safe to re-run.
-- ============================================================

create or replace function public.can_log_sheet()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.current_user_role() = 'manager'
                  or upper(public.my_department()) = 'SHEET', false);
$$;

create or replace function public.set_sheet_route(p_item_ids bigint[], p_route text[])
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_order  constant text[] := array['punch','cut','bend','weld'];
  v_route  text[];
  v_item   public.wo_production_items;
  v_stage  text;
  v_prev   numeric;
  v_done   numeric;
  v_updated bigint[] := '{}';
  v_skipped jsonb := '[]'::jsonb;
begin
  if not public.can_log_sheet() then
    raise exception 'تحديد مسار الصاج لقسم الصاج والمدير فقط';
  end if;
  if not (coalesce(p_route, '{}') <@ v_order) then
    raise exception 'مرحلة غير معروفة في المسار';
  end if;

  -- ترتيب ثابت ومن غير تكرار مهما كان ترتيب الإدخال
  select coalesce(array_agg(s order by array_position(v_order, s)), '{}')
    into v_route
    from (select distinct unnest(coalesce(p_route, '{}')) as s) x;

  for v_item in
    select * from public.wo_production_items where id = any(p_item_ids) order by id for update
  loop
    if exists (select 1 from public.wo_substage_log where production_item_id = v_item.id) then
      v_skipped := v_skipped || jsonb_build_object('id', v_item.id, 'description', v_item.description);
      continue;
    end if;

    update public.wo_production_items set sheet_route = v_route where id = v_item.id;

    -- ضبط العدادات: اللي اتسجل صاج يدوي قبل كده يتحسب إنه عدّى على كل المراحل،
    -- وكل مرحلة متزدش عن اللي قبلها (تسلسل سليم)
    v_prev := v_item.qty;
    foreach v_stage in array v_route loop
      select qty_done into v_done from public.wo_item_substages
       where production_item_id = v_item.id and stage = v_stage;
      v_done := least(greatest(coalesce(v_done, 0), v_item.qty_sheet), v_prev);

      update public.wo_item_substages set qty_done = v_done, updated_at = now()
       where production_item_id = v_item.id and stage = v_stage;
      if not found then
        insert into public.wo_item_substages (production_item_id, stage, qty_done)
        values (v_item.id, v_stage, v_done);
      end if;
      v_prev := v_done;
    end loop;

    v_updated := v_updated || v_item.id;
  end loop;

  return jsonb_build_object('route', to_jsonb(v_route), 'updated', to_jsonb(v_updated), 'skipped', v_skipped);
end $$;

create or replace function public.log_sheet_substage(
  p_item_id bigint, p_stage text, p_qty numeric,
  p_machine_id bigint default null, p_note text default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_item     public.wo_production_items;
  v_idx      int;
  v_prev     numeric;
  v_done     numeric;
  v_avail    numeric;
  v_last     boolean;
  v_delta    numeric := 0;
  v_machine  public.machines;
  v_required boolean;
begin
  if not public.can_log_sheet() then
    raise exception 'غير مسموح لك بالتسجيل على مراحل الصاج';
  end if;

  select * into v_item from public.wo_production_items where id = p_item_id for update;
  if not found then raise exception 'البند غير موجود'; end if;

  v_idx := array_position(v_item.sheet_route, p_stage);
  if v_idx is null then
    raise exception 'مرحلة % مش في مسار البند ده', public.sheet_stage_label(p_stage);
  end if;
  if p_qty is null or p_qty <= 0 then raise exception 'أدخل كمية صحيحة'; end if;

  -- المكنة
  select coalesce((select value not in ('false'::jsonb, 'null'::jsonb, '0'::jsonb, '""'::jsonb)
                     from public.app_settings where key = 'machine_required_for_log'), false)
    into v_required;
  if p_machine_id is null and v_required then raise exception 'اختيار المكنة إجباري'; end if;
  if p_machine_id is not null then
    select * into v_machine from public.machines
     where id = p_machine_id and upper(department) = 'SHEET';
    if not found or not v_machine.active then raise exception 'المكنة غير متاحة'; end if;
    if v_machine.stage is not null and v_machine.stage <> p_stage then
      raise exception 'المكنة % مخصصة لمرحلة %', v_machine.name, public.sheet_stage_label(v_machine.stage);
    end if;
  end if;

  -- المتاح = اللي خلص من المرحلة اللي قبلها في المسار − اللي اتعمل هنا
  if v_idx = 1 then
    v_prev := v_item.qty;
  else
    select qty_done into v_prev from public.wo_item_substages
     where production_item_id = p_item_id and stage = v_item.sheet_route[v_idx - 1];
  end if;
  select qty_done into v_done from public.wo_item_substages
   where production_item_id = p_item_id and stage = p_stage;
  v_prev  := coalesce(v_prev, 0);
  v_done  := coalesce(v_done, 0);
  v_avail := greatest(v_prev - v_done, 0);

  if p_qty > v_avail then
    if v_idx > 1 and v_avail = 0 then
      raise exception 'لسه مفيش قطع خلصت من % — مفيش حاجة متاحة لـ %',
        public.sheet_stage_label(v_item.sheet_route[v_idx - 1]), public.sheet_stage_label(p_stage);
    end if;
    raise exception 'الكمية (%) أكبر من المتاح في % (%)', p_qty, public.sheet_stage_label(p_stage), v_avail;
  end if;

  update public.wo_item_substages set qty_done = qty_done + p_qty, updated_at = now()
   where production_item_id = p_item_id and stage = p_stage;
  if not found then
    insert into public.wo_item_substages (production_item_id, stage, qty_done)
    values (p_item_id, p_stage, p_qty);
  end if;

  insert into public.wo_substage_log (production_item_id, stage, qty, machine_id, note)
  values (p_item_id, p_stage, p_qty, p_machine_id, p_note);

  -- آخر مرحلة ← إجمالي الصاج
  v_last := v_idx = array_length(v_item.sheet_route, 1);
  if v_last then
    v_delta := greatest(v_done + p_qty - v_item.qty_sheet, 0);
    if v_delta > 0 then
      perform set_config('eg.via_route', 'on', true);
      perform public.log_production(
        p_item_id => p_item_id, p_stage => 'sheet', p_qty => v_delta,
        p_machine_id => p_machine_id, p_note => p_note);
      perform set_config('eg.via_route', 'off', true);
    end if;
  end if;

  return jsonb_build_object(
    'stage', p_stage,
    'qty_done', v_done + p_qty,
    'qty_sheet', (select qty_sheet from public.wo_production_items where id = p_item_id),
    'sheet_added', v_delta);
end $$;

revoke all on function public.can_log_sheet() from public, anon;
revoke all on function public.set_sheet_route(bigint[], text[]) from public, anon;
revoke all on function public.log_sheet_substage(bigint, text, numeric, bigint, text) from public, anon;
grant execute on function public.can_log_sheet() to authenticated;
grant execute on function public.set_sheet_route(bigint[], text[]) to authenticated;
grant execute on function public.log_sheet_substage(bigint, text, numeric, bigint, text) to authenticated;

-- الصفحة بتقرا السجل علشان تعرف البنود المقفول مسارها
drop policy if exists wo_substage_log_read on public.wo_substage_log;
create policy wo_substage_log_read on public.wo_substage_log for select to authenticated using (true);
