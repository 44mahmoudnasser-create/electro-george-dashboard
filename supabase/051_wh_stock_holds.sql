-- ============================================================
-- 051 — حجز رصيد من المخزن (مركز التوزيع) لصنف معيّن
-- • تخطيط المواد (matplanning) يحجز كمية من رصيد موقع معيّن، ويربطها اختياريًا ببند أمر عمل
-- • الحجز بيمشي من محرك الحركات (post_wh_movement: RESERVE / RELEASE) فبيزوّد qty_reserved
--   ويقلل المتاح، والصرف والتحويل مايقدروش يمسّوا الكمية المحجوزة
-- • فك الحجز بيرجّع الكمية للمتاح (الحجز بيفضل في السجل بحالة RELEASED)
-- • صلاحية جديدة hold_stock (بتتعدل من صفحة صلاحيات المخزن)
-- Safe to re-run.
-- ============================================================

create table if not exists public.wh_stock_holds (
  id                 bigint generated always as identity primary key,
  inventory_id       bigint not null references public.wh_inventory(id),
  item_id            bigint not null references public.wh_items(id),
  location_id        bigint not null references public.wh_locations(id),
  batch_no           text not null default '',
  serial_no          text not null default '',
  qty                numeric(14,3) not null check (qty > 0),
  work_order_item_id bigint references public.work_order_items(id) on delete set null,
  note               text,
  status             text not null default 'ACTIVE' check (status in ('ACTIVE', 'RELEASED')),
  created_by         uuid default auth.uid(),
  created_at         timestamptz not null default now(),
  released_by        uuid,
  released_at        timestamptz
);
create index if not exists wh_stock_holds_item_idx on public.wh_stock_holds (item_id) where status = 'ACTIVE';
create index if not exists wh_stock_holds_wo_item_idx on public.wh_stock_holds (work_order_item_id);

alter table public.wh_stock_holds enable row level security;
drop policy if exists wh_stock_holds_read on public.wh_stock_holds;
create policy wh_stock_holds_read on public.wh_stock_holds for select to authenticated
  using (public.wh_has_permission('hold_stock') or public.wh_has_permission('view_inventory'));
-- الكتابة من الدوال بس
revoke insert, update, delete on public.wh_stock_holds from anon, authenticated;

insert into public.wh_role_permissions (role, permission) values ('matplanning', 'hold_stock')
on conflict do nothing;

-- ---------- حجز ----------
create or replace function public.wh_hold_stock(
  p_inventory_id bigint, p_qty numeric, p_work_order_item_id bigint, p_note text)
returns bigint
language plpgsql security definer set search_path to 'public'
as $$
declare
  v_inv  public.wh_inventory;
  v_hold bigint;
begin
  perform public.wh_require('hold_stock');
  if p_qty is null or p_qty <= 0 then raise exception 'QTY_INVALID'; end if;

  select * into v_inv from public.wh_inventory where id = p_inventory_id;
  if not found then raise exception 'BALANCE_NOT_FOUND'; end if;
  if p_work_order_item_id is not null
     and not exists (select 1 from public.work_order_items where id = p_work_order_item_id) then
    raise exception 'WO_ITEM_NOT_FOUND';
  end if;

  insert into public.wh_stock_holds
    (inventory_id, item_id, location_id, batch_no, serial_no, qty, work_order_item_id, note)
  values
    (v_inv.id, v_inv.item_id, v_inv.location_id, v_inv.batch_no, v_inv.serial_no, p_qty,
     p_work_order_item_id, nullif(btrim(coalesce(p_note, '')), ''))
  returning id into v_hold;

  -- بيقفل سطر الرصيد ويرفض لو الكمية أكبر من المتاح
  perform public.post_wh_movement('RESERVE', 'RESERVED', v_inv.item_id, v_inv.location_id,
    v_inv.batch_no, v_inv.serial_no, p_qty, null, 'HOLD #' || v_hold || coalesce(' — ' || nullif(btrim(p_note), ''), ''));
  return v_hold;
end;
$$;

-- ---------- فك الحجز ----------
create or replace function public.wh_release_hold(p_hold_id bigint)
returns void
language plpgsql security definer set search_path to 'public'
as $$
declare
  v_hold public.wh_stock_holds;
begin
  perform public.wh_require('hold_stock');
  select * into v_hold from public.wh_stock_holds where id = p_hold_id for update;
  if not found then raise exception 'HOLD_NOT_FOUND'; end if;
  if v_hold.status <> 'ACTIVE' then raise exception 'HOLD_NOT_ACTIVE'; end if;

  perform public.post_wh_movement('RELEASE', 'RESERVED', v_hold.item_id, v_hold.location_id,
    v_hold.batch_no, v_hold.serial_no, -v_hold.qty, null, 'RELEASE HOLD #' || v_hold.id);

  update public.wh_stock_holds
     set status = 'RELEASED', released_by = auth.uid(), released_at = now()
   where id = v_hold.id;
end;
$$;

revoke all on function public.wh_hold_stock(bigint, numeric, bigint, text) from public, anon;
revoke all on function public.wh_release_hold(bigint) from public, anon;
grant execute on function public.wh_hold_stock(bigint, numeric, bigint, text) to authenticated;
grant execute on function public.wh_release_hold(bigint) to authenticated;
