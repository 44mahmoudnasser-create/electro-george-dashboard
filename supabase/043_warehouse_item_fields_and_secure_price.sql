-- ============================================================
-- 043 — أصناف المخزن: الحقول الجديدة + سعر الوحدة مشفّر
-- - code = كود البازار (بيتكتب يدوي)
-- - name = الاسم العربي، name_en = الاسم الإنجليزي، part_no = رقم القطعة
-- - category / manufacturing = قوايم بتتضاف من السيستم
-- - unit_price_enc = السعر مشفّر (التشفير والفك بيحصلوا في السيرفر، مش في الداتابيز)
--   والعمود ده مش مقروء من أي حد عن طريق الـ API.
-- Safe to re-run.
-- ============================================================

-- 1) قوايم الفئات والتصنيع
create table if not exists public.wh_categories (
  id         bigint generated always as identity primary key,
  name       text not null unique check (btrim(name) <> ''),
  created_at timestamptz not null default now()
);

create table if not exists public.wh_manufacturing (
  id         bigint generated always as identity primary key,
  name       text not null unique check (btrim(name) <> ''),
  created_at timestamptz not null default now()
);

alter table public.wh_categories    enable row level security;
alter table public.wh_manufacturing enable row level security;

drop policy if exists wh_categories_read on public.wh_categories;
create policy wh_categories_read on public.wh_categories
  for select to authenticated using (true);
drop policy if exists wh_categories_write on public.wh_categories;
create policy wh_categories_write on public.wh_categories
  for all to authenticated
  using (public.wh_has_permission('manage_master'))
  with check (public.wh_has_permission('manage_master'));

drop policy if exists wh_manufacturing_read on public.wh_manufacturing;
create policy wh_manufacturing_read on public.wh_manufacturing
  for select to authenticated using (true);
drop policy if exists wh_manufacturing_write on public.wh_manufacturing;
create policy wh_manufacturing_write on public.wh_manufacturing
  for all to authenticated
  using (public.wh_has_permission('manage_master'))
  with check (public.wh_has_permission('manage_master'));

-- 2) حقول الصنف الجديدة
alter table public.wh_items add column if not exists name_en text;
alter table public.wh_items add column if not exists part_no text;
alter table public.wh_items add column if not exists category_id bigint references public.wh_categories(id);
alter table public.wh_items add column if not exists manufacturing_id bigint references public.wh_manufacturing(id);
alter table public.wh_items add column if not exists unit_price_enc text;
alter table public.wh_items add column if not exists price_updated_at timestamptz;

-- 3) نقل الفئة النصية القديمة للقايمة الجديدة
insert into public.wh_categories (name)
select distinct btrim(category) from public.wh_items
where category is not null and btrim(category) <> ''
on conflict (name) do nothing;

update public.wh_items i set category_id = c.id
from public.wh_categories c
where c.name = btrim(i.category) and i.category_id is null;

alter table public.wh_items drop column if exists category;

-- 4) كود البازار: يدوي، حروف وأرقام وشرطات بس
alter table public.wh_items drop constraint if exists wh_items_code_check;
alter table public.wh_items add constraint wh_items_code_check
  check (code ~ '^[A-Za-z0-9][A-Za-z0-9._/-]{0,29}$');

-- 5) الصلاحية الجديدة: رؤية الأسعار (المدير وأمين المخزن)
insert into public.wh_role_permissions (role, permission) values
  ('manager', 'view_prices'),
  ('warehouse', 'view_prices')
on conflict do nothing;

-- 6) السعر مش مقروء من الـ API خالص: بنقفل الجدول على الأعمدة المسموحة بس
revoke select on public.wh_items from anon, authenticated;
grant select (id, code, name, name_en, part_no, unit, min_qty, track_batch, track_serial,
              inspection, status, created_at, category_id, manufacturing_id)
  on public.wh_items to authenticated;
