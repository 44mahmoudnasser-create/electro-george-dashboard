-- ============================================================
-- 054 — تفعيل RLS على wo_bom_items
-- - الجدول كان عليه سياسات بس RLS مقفول، فأي حد معاه الـ anon key
--   كان يقدر يقرا ويعدّل كل البنود.
-- - القراءة: لأي مستخدم مسجل (زي work_order_items)، والواجهة بتفلتر لكل قسم.
-- - التعديل/الحذف/الإضافة: المدير ومكتب التصميم، بالإضافة لسياسات القسم الموجودة.
-- Safe to re-run.
-- ============================================================

drop policy if exists wo_bom_items_read on public.wo_bom_items;
create policy wo_bom_items_read on public.wo_bom_items
  for select to authenticated using (true);

drop policy if exists wo_bom_items_design_write on public.wo_bom_items;
create policy wo_bom_items_design_write on public.wo_bom_items
  for all to authenticated
  using (public.is_manager_user() or public.is_design_user())
  with check (public.is_manager_user() or public.is_design_user());

alter table public.wo_bom_items enable row level security;
