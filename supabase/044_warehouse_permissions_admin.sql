-- ============================================================
-- 044 — صفحة إدارة صلاحيات المخزن
-- - المدير بس يقدر يغيّر جدول الصلاحيات (صلاحية manage_permissions)
-- - الجدول كان بيتقري بس؛ دلوقتي فيه سياسة كتابة واحدة مربوطة بالصلاحية دي
-- Safe to re-run.
-- ============================================================

insert into public.wh_role_permissions (role, permission) values
  ('manager', 'manage_permissions')
on conflict do nothing;

drop policy if exists wh_role_permissions_write on public.wh_role_permissions;
create policy wh_role_permissions_write on public.wh_role_permissions
  for all to authenticated
  using (public.wh_has_permission('manage_permissions'))
  with check (public.wh_has_permission('manage_permissions'));
