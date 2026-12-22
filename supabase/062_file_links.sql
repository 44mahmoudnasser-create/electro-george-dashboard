-- ============================================================
-- 062 — مكتبة الملفات (روابط/مسارات بدل رفع الملفات)
-- - أدمن مكتب التصميم (role = admin و القسم DESIGN) بيضيف الملف:
--   اسم + مسار الملف (على السيرفر/الشبكة أو لينك) + الأقسام اللي تشوفه.
-- - كل قسم بيشوف بس الملفات المتاحة له. المدير وحساب العرض بيشوفوا الكل.
-- Safe to re-run.
-- ============================================================

create table if not exists public.file_links (
  id          bigserial primary key,
  title       text not null check (btrim(title) <> ''),
  path        text not null check (btrim(path) <> ''),
  notes       text,
  wo_id       bigint references public.work_orders(id) on delete set null,
  departments text[] not null default '{}' check (cardinality(departments) > 0),
  created_by  uuid references auth.users(id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_by  uuid references auth.users(id) on delete set null,
  updated_at  timestamptz not null default now()
);
create index if not exists file_links_departments_idx on public.file_links using gin (departments);

-- أدمن مكتب التصميم (أو المدير) هو اللي يضيف ويعدّل
create or replace function public.can_manage_file_links()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.app_users u
     where u.id = auth.uid()
       and (u.role = 'manager'
            or (u.role = 'admin' and public.resolve_department(u.department) = 'DESIGN'))
  );
$$;

-- الأقسام اللي المستخدم ينتمي لها (القسم الحالي + أقسامه الإضافية)
create or replace function public.my_file_departments()
returns text[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(distinct d) filter (where d is not null), '{}')
    from (
      select public.resolve_department(u.department) d from public.app_users u where u.id = auth.uid()
      union
      select public.resolve_department(d) from public.my_allowed_departments() d
    ) x;
$$;

alter table public.file_links enable row level security;

drop policy if exists file_links_read on public.file_links;
create policy file_links_read on public.file_links for select to authenticated
  using ((select public.can_manage_file_links()) or departments && (select public.my_file_departments()));
drop policy if exists file_links_insert on public.file_links;
create policy file_links_insert on public.file_links for insert to authenticated
  with check ((select public.can_manage_file_links()));
drop policy if exists file_links_update on public.file_links;
create policy file_links_update on public.file_links for update to authenticated
  using ((select public.can_manage_file_links())) with check ((select public.can_manage_file_links()));
drop policy if exists file_links_delete on public.file_links;
create policy file_links_delete on public.file_links for delete to authenticated
  using ((select public.can_manage_file_links()));

create or replace function public.touch_file_links()
returns trigger language plpgsql set search_path = public as $$
begin
  new.title := btrim(new.title);
  new.path := btrim(new.path);
  new.departments := array(select distinct upper(btrim(d)) from unnest(new.departments) d where btrim(d) <> '');
  if tg_op = 'UPDATE' then
    new.created_by := old.created_by;
    new.created_at := old.created_at;
    new.updated_by := auth.uid();
    new.updated_at := now();
  end if;
  return new;
end;
$$;
drop trigger if exists trg_touch_file_links on public.file_links;
create trigger trg_touch_file_links before insert or update on public.file_links
  for each row execute function public.touch_file_links();

-- حساب "عرض فقط" (058): يقرا وما يكتبش
drop policy if exists viewer_read on public.file_links;
create policy viewer_read on public.file_links for select to authenticated using ((select public.is_viewer_user()));
drop trigger if exists trg_block_viewer_writes on public.file_links;
create trigger trg_block_viewer_writes before insert or update or delete on public.file_links
  for each statement execute function public.block_viewer_writes();
