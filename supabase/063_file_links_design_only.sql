-- ============================================================
-- 063 — مكتبة الملفات: الإضافة والتعديل والحذف لقسم مكتب التصميم بس
-- (المدير مبقاش يضيف، لكن لسه بيشوف كل الملفات)
-- Safe to re-run.
-- ============================================================

create or replace function public.can_manage_file_links()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.app_users u
     where u.id = auth.uid()
       and public.resolve_department(u.department) = 'DESIGN'
  );
$$;

drop policy if exists file_links_read on public.file_links;
create policy file_links_read on public.file_links for select to authenticated
  using ((select public.can_manage_file_links()) or (select public.is_manager_user())
         or departments && (select public.my_file_departments()));
