-- ============================================================
-- 052 — تصحيح اسم دور تخطيط المواد: matplaning ← matplanning
-- • المستخدمين وصلاحيات المخزن بتاعة الدور القديم بتتنقل للاسم الصحيح
-- Safe to re-run.
-- ============================================================

update public.app_users set role = 'matplanning' where role = 'matplaning';

insert into public.wh_role_permissions (role, permission)
select 'matplanning', permission from public.wh_role_permissions where role = 'matplaning'
on conflict do nothing;
delete from public.wh_role_permissions where role = 'matplaning';
