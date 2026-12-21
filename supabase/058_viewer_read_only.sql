-- ============================================================
-- 058 — دور "عرض فقط" (planing / planning / viewer)
-- - بيقرا كل الجداول (زي المدير): سياسة SELECT على كل جدول.
-- - ممنوع من أي إضافة أو تعديل أو حذف: trigger على مستوى الجملة في كل جدول
--   (بيشتغل حتى جوه الدوال اللي بتتخطى RLS، لأن auth.uid() هو نفس المستخدم).
-- - المخزن: يشوف الأرصدة والأسعار بس.
-- - تخزين الملفات: ممنوع من الرفع والتعديل والحذف.
-- Safe to re-run.
-- ============================================================

create or replace function public.is_viewer_user()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.app_users u
                  where u.id = auth.uid() and u.role in ('planing', 'planning', 'viewer'))
$$;

create or replace function public.block_viewer_writes()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and public.is_viewer_user() then
    raise exception 'حساب عرض فقط — لا يمكن الحفظ أو التعديل' using errcode = '42501';
  end if;
  return null;
end;
$$;

do $$
declare t record;
begin
  for t in
    select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind in ('r', 'p') and c.relrowsecurity
  loop
    execute format('drop policy if exists viewer_read on public.%I', t.relname);
    execute format('create policy viewer_read on public.%I for select to authenticated using ((select public.is_viewer_user()))', t.relname);

    execute format('drop trigger if exists trg_block_viewer_writes on public.%I', t.relname);
    execute format('create trigger trg_block_viewer_writes before insert or update or delete on public.%I
                    for each statement execute function public.block_viewer_writes()', t.relname);
  end loop;
end $$;

-- تخزين الملفات
drop policy if exists viewer_no_insert on storage.objects;
create policy viewer_no_insert on storage.objects as restrictive for insert to authenticated with check (not (select public.is_viewer_user()));
drop policy if exists viewer_no_update on storage.objects;
create policy viewer_no_update on storage.objects as restrictive for update to authenticated using (not (select public.is_viewer_user()));
drop policy if exists viewer_no_delete on storage.objects;
create policy viewer_no_delete on storage.objects as restrictive for delete to authenticated using (not (select public.is_viewer_user()));

-- المخزن: عرض الأرصدة والأسعار بس
insert into public.wh_role_permissions (role, permission)
select r, p from unnest(array['planing', 'planning', 'viewer']) r, unnest(array['view_inventory', 'view_prices']) p
where not exists (select 1 from public.wh_role_permissions w where w.role = r and w.permission = p);
