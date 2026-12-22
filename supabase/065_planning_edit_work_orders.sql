-- ============================================================
-- 065 — التخطيط (planing / planning) يعدّل بيانات أوامر العمل
-- - نفس صلاحيات المدير على: بيانات الأمر، البنود، قائمة الإنتاج، BOM، Total BOM، حالة الأقسام.
-- - ممنوع: إنشاء أو حذف أمر، تسجيل إنتاج، صرف مواد، وأي حاجة بره أوامر العمل (عرض فقط زي 058).
-- - دور viewer لسه عرض فقط بالكامل.
-- لازم قائمة الجداول تفضل زي PLANNER_WRITES في lib/supabase.ts
-- Safe to re-run.
-- ============================================================

create or replace function public.is_planner_user()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.app_users u
                  where u.id = auth.uid() and u.role in ('planing', 'planning'))
$$;
revoke all on function public.is_planner_user() from public, anon;
grant execute on function public.is_planner_user() to authenticated;

-- pg_trigger_depth() > 1: كتابة تابعة لتعديل مسموح (سجل النشاط، cascade، ...)
create or replace function public.block_viewer_writes()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.is_viewer_user() then return null; end if;
  if public.is_planner_user() then
    if pg_trigger_depth() > 1 or tg_table_name in (
         'work_orders', 'work_order_items', 'wo_production_items', 'wo_bom_items', 'wo_total_bom',
         'wo_department_status', 'wo_status_history', 'activity_log') then
      return null;
    end if;
    raise exception 'حساب التخطيط يعدّل بيانات أوامر العمل فقط' using errcode = '42501';
  end if;
  raise exception 'حساب عرض فقط — لا يمكن الحفظ أو التعديل' using errcode = '42501';
end;
$$;

-- الأمر نفسه: تعديل بس (من غير إنشاء أو حذف)
drop policy if exists planner_update on public.work_orders;
create policy planner_update on public.work_orders for update to authenticated
  using ((select public.is_planner_user())) with check ((select public.is_planner_user()));
do $$
declare t text;
begin
  foreach t in array array['work_order_items', 'wo_production_items', 'wo_bom_items'] loop
    execute format('drop policy if exists planner_write on public.%I', t);
    execute format('create policy planner_write on public.%I for all to authenticated
      using ((select public.is_planner_user())) with check ((select public.is_planner_user()))', t);
  end loop;
end $$;

-- دوال الحماية الموجودة: التخطيط زي المدير (تعديل سطر الفحص بس، وباقي الدالة زي ما هي)
do $$
declare r record; v_def text; v_new text;
begin
  for r in select * from (values
    ('guard_work_orders', 'if v_role = ''manager'' then',
       'if v_role = ''manager'' or (tg_op = ''UPDATE'' and public.is_planner_user()) then'),
    ('guard_work_order_items', 'select role into v_role from public.app_users where id = auth.uid();',
       'select role into v_role from public.app_users where id = auth.uid(); if public.is_planner_user() then v_role := ''manager''; end if;'),
    ('guard_item_children', 'if v_role = ''manager'' then',
       'if v_role = ''manager'' or public.is_planner_user() then'),
    ('set_item_department_status', 'if v_user.role <> ''manager'' and',
       'if v_user.role <> ''manager'' and not public.is_planner_user() and'),
    ('set_total_bom', '(v_user.role <> ''manager''',
       '(v_user.role <> ''manager'' and not public.is_planner_user()')
  ) x(fn, a, b) loop
    select pg_get_functiondef(p.oid) into strict v_def from pg_proc p
     where p.pronamespace = 'public'::regnamespace and p.proname = r.fn;
    if v_def like '%is_planner_user%' then continue; end if;
    v_new := replace(v_def, r.a, r.b);
    if v_new = v_def then raise exception 'pattern not found in %', r.fn; end if;
    execute v_new;
  end loop;
end $$;
