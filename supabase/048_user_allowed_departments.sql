-- ============================================================
-- 048 — أقسام مسموحة لكل مستخدم + تبديل القسم الحالي
-- • home_department: القسم الأساسي للمستخدم (مش بيتغير مع التبديل)
-- • user_departments: أقسام إضافية مسموحة للمستخدم، المدير بس اللي بيديرها
-- • app_users.department = القسم الحالي اللي كل التسجيلات بتتسجل عليه (زي ما هو، الـ RLS مفيهوش تغيير)
-- • switch_department(): بتغيّر القسم الحالي بس لو القسم ضمن المسموح
-- Safe to re-run.
-- ============================================================

-- 1) القسم الأساسي
alter table public.app_users add column if not exists home_department text;
update public.app_users set home_department = department where home_department is null and department is not null;

-- 2) الأقسام الإضافية
create table if not exists public.user_departments (
  user_id     uuid not null references public.app_users(id) on delete cascade,
  department  text not null references public.departments(code),
  primary key (user_id, department)
);

alter table public.user_departments enable row level security;

drop policy if exists ud_read on public.user_departments;
create policy ud_read on public.user_departments
  for select to authenticated
  using (user_id = auth.uid() or current_user_role() = 'manager');

drop policy if exists ud_manager_write on public.user_departments;
create policy ud_manager_write on public.user_departments
  for all to authenticated
  using (current_user_role() = 'manager')
  with check (current_user_role() = 'manager');

grant select, insert, update, delete on public.user_departments to authenticated;

-- 3) الأقسام المسموحة للمستخدم الحالي (الأساسي + الإضافية)
create or replace function public.my_allowed_departments()
returns setof text
language sql stable security definer set search_path = public
as $$
  select home_department from public.app_users
   where id = auth.uid() and home_department is not null
  union
  select department from public.user_departments
   where user_id = auth.uid()
$$;

-- 4) تبديل القسم الحالي (بيتأكد إن القسم مسموح قبل التغيير)
create or replace function public.switch_department(p_dept text)
returns text
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'لازم تكون مسجل دخول';
  end if;
  if p_dept is null or not exists (
    select 1 from public.my_allowed_departments() as allowed where allowed = p_dept
  ) then
    raise exception 'القسم ده مش مسموحلك';
  end if;
  update public.app_users set department = p_dept where id = auth.uid();
  return p_dept;
end $$;

revoke execute on function public.switch_department(text) from public, anon;
grant execute on function public.switch_department(text) to authenticated;
revoke execute on function public.my_allowed_departments() from public, anon;
grant execute on function public.my_allowed_departments() to authenticated;
