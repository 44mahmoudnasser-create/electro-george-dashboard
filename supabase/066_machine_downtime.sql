-- ============================================================
-- 066 — تسجيل أعطال (توقفات) ماكينات الصاج
-- - machines.machine_type: punch / laser / shear / press_brake / welding
-- - downtime_types: الأنواع العامة (machine_type = null) + أنواع كل ماكينة.
--   المدير يضيف/يعدّل الاسم/يعطّل من الواجهة. مفيش حذف.
-- - machine_downtime: السجل. القواعد كلها في trigger واحد.
-- - التسجيل للمدير وقسم الصاج، والتخطيط وحساب العرض يشوفوا بس.
-- Safe to re-run.
-- ============================================================

alter table public.machines add column if not exists machine_type text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'machines_machine_type_chk') then
    alter table public.machines add constraint machines_machine_type_chk
      check (machine_type is null or machine_type in ('punch','laser','shear','press_brake','welding'));
  end if;
end $$;
-- المقص ممكن يكون Laser أو Shear، فبيتحدد يدوي
update public.machines
   set machine_type = case stage when 'punch' then 'punch' when 'bend' then 'press_brake' when 'weld' then 'welding' end
 where machine_type is null and stage in ('punch','bend','weld') and upper(department) = 'SHEET';

/* ─────────── الأنواع ─────────── */

create table if not exists public.downtime_types (
  id           bigserial primary key,
  name         text not null check (btrim(name) <> ''),
  machine_type text check (machine_type is null or machine_type in ('punch','laser','shear','press_brake','welding')),
  active       boolean not null default true,
  sort_order   int not null default 100,
  created_at   timestamptz not null default now()
);
create unique index if not exists downtime_types_name_uq
  on public.downtime_types (lower(btrim(name)), coalesce(machine_type, ''));

insert into public.downtime_types (name, machine_type, sort_order) values
  ('عطل ميكانيكي', null, 1),
  ('عطل كهربائي', null, 2),
  ('هيدروليك / هواء', null, 3),
  ('صيانة مخططة / نظافة', null, 4),
  ('عدم وجود مشغّل', null, 5),
  ('عدم وجود خامة / أمر شغل', null, 6),
  ('تجهيز / تغيير شغلة', null, 7),
  ('جودة / إعادة تشغيل', null, 8),
  ('أخرى', null, 999),
  ('تغيير / تلف العدة', 'punch', 1),
  ('انحشار الصاج / عطل الكلامب', 'punch', 2),
  ('النوزل / العدسة / ضبط الشعاع', 'laser', 1),
  ('الغاز / التشيلر / الشفط', 'laser', 2),
  ('تغيير / ضبط السكينة', 'shear', 1),
  ('عطل المحدد الخلفي', 'shear', 2),
  ('تغيير الإسطمبة / ضبط الزاوية', 'press_brake', 1),
  ('عطل المحدد الخلفي', 'press_brake', 2),
  ('تغيير السلك / الغاز / التيب', 'welding', 1),
  ('عطل ماكينة اللحام / التبريد', 'welding', 2)
on conflict do nothing;

/* ─────────── السجل ─────────── */

create table if not exists public.machine_downtime (
  id              bigserial primary key,
  machine_id      bigint not null references public.machines(id) on delete restrict,
  type_id         bigint not null references public.downtime_types(id) on delete restrict,
  started_at      timestamptz not null default now(),
  ended_at        timestamptz,
  note            text,
  created_by      uuid references auth.users(id) on delete set null,
  created_by_name text,   -- اسم وقت التسجيل: مستخدم الصاج مايقدرش يقرا app_users
  created_at      timestamptz not null default now(),
  updated_by      uuid references auth.users(id) on delete set null,
  updated_at      timestamptz not null default now(),
  check (ended_at is null or ended_at >= started_at)
);
create index if not exists machine_downtime_machine_idx on public.machine_downtime (machine_id, started_at desc);
create index if not exists machine_downtime_type_idx on public.machine_downtime (type_id);
create index if not exists machine_downtime_started_idx on public.machine_downtime (started_at);
create unique index if not exists machine_downtime_one_open on public.machine_downtime (machine_id) where ended_at is null;

create or replace function public.check_machine_downtime()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_machine public.machines;
  v_type    public.downtime_types;
begin
  -- الدقة بالدقيقة علشان نهاية توقف وبداية اللي بعده في نفس الدقيقة مايتعارضوش
  new.started_at := date_trunc('minute', new.started_at);
  new.ended_at := date_trunc('minute', new.ended_at);
  new.note := nullif(btrim(new.note), '');

  -- القفل بيمنع تسجيلين في نفس اللحظة على نفس الماكينة
  select * into v_machine from public.machines where id = new.machine_id for update;
  if not found or upper(v_machine.department) <> 'SHEET' then
    raise exception 'الماكينة غير موجودة في قسم الصاج';
  end if;

  if tg_op = 'INSERT' then
    if not v_machine.active then raise exception 'الماكينة معطّلة من الإدارة'; end if;
    new.created_by := auth.uid();
    new.created_at := now();
    select coalesce(nullif(btrim(full_name), ''), email) into new.created_by_name from public.app_users where id = auth.uid();
  else
    if new.machine_id <> old.machine_id then raise exception 'لا يمكن نقل العطل إلى ماكينة أخرى'; end if;
    new.created_by := old.created_by;
    new.created_by_name := old.created_by_name;
    new.created_at := old.created_at;
  end if;
  new.updated_by := auth.uid();
  new.updated_at := now();

  -- النوع بيتفحص عند التسجيل أو تغييره بس، فالسجلات القديمة تفضل سليمة لو النوع اتعطّل
  if tg_op = 'INSERT' or new.type_id is distinct from old.type_id then
    select * into v_type from public.downtime_types where id = new.type_id;
    if not found then raise exception 'نوع العطل غير موجود'; end if;
    if not v_type.active then raise exception 'نوع العطل غير مفعّل'; end if;
    if v_type.machine_type is not null and v_type.machine_type is distinct from v_machine.machine_type then
      raise exception 'نوع العطل لا يخص هذه الماكينة';
    end if;
  end if;

  if new.ended_at < new.started_at then raise exception 'نهاية العطل قبل بدايته'; end if;
  if greatest(new.started_at, new.ended_at) > now() + interval '5 minutes' then
    raise exception 'وقت العطل في المستقبل';
  end if;
  if new.ended_at is null and exists (
    select 1 from public.machine_downtime d
     where d.machine_id = new.machine_id and d.ended_at is null and d.id <> new.id) then
    raise exception 'الماكينة عليها عطل مفتوح بالفعل — أنهِه أولاً';
  end if;
  if exists (
    select 1 from public.machine_downtime d
     where d.machine_id = new.machine_id and d.id <> new.id
       and d.started_at < coalesce(new.ended_at, 'infinity')
       and coalesce(d.ended_at, 'infinity') > new.started_at) then
    raise exception 'الوقت متداخل مع عطل آخر مسجل على نفس الماكينة';
  end if;
  return new;
end $$;
drop trigger if exists trg_check_machine_downtime on public.machine_downtime;
create trigger trg_check_machine_downtime before insert or update on public.machine_downtime
  for each row execute function public.check_machine_downtime();

-- نوع عليه سجلات: يتغير اسمه أو يتعطّل، لكن ماينفعش يتنقل لماكينة تانية
create or replace function public.check_downtime_type()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.name := btrim(new.name);
  if tg_op = 'UPDATE' and new.machine_type is distinct from old.machine_type
     and exists (select 1 from public.machine_downtime where type_id = old.id) then
    raise exception 'هذا النوع له سجلات، ولا يمكن تغيير الماكينة الخاصة به';
  end if;
  return new;
end $$;
drop trigger if exists trg_check_downtime_type on public.downtime_types;
create trigger trg_check_downtime_type before insert or update on public.downtime_types
  for each row execute function public.check_downtime_type();

revoke execute on function public.check_machine_downtime(), public.check_downtime_type() from public, anon, authenticated;

/* ─────────── الصلاحيات (مفيش سياسة حذف عن قصد) ─────────── */

alter table public.downtime_types enable row level security;
alter table public.machine_downtime enable row level security;

drop policy if exists downtime_types_read on public.downtime_types;
create policy downtime_types_read on public.downtime_types for select to authenticated
  using ((select public.can_log_sheet()));
drop policy if exists downtime_types_insert on public.downtime_types;
create policy downtime_types_insert on public.downtime_types for insert to authenticated
  with check ((select public.is_manager_user()));
drop policy if exists downtime_types_update on public.downtime_types;
create policy downtime_types_update on public.downtime_types for update to authenticated
  using ((select public.is_manager_user())) with check ((select public.is_manager_user()));

drop policy if exists machine_downtime_read on public.machine_downtime;
create policy machine_downtime_read on public.machine_downtime for select to authenticated
  using ((select public.can_log_sheet()));
drop policy if exists machine_downtime_insert on public.machine_downtime;
create policy machine_downtime_insert on public.machine_downtime for insert to authenticated
  with check ((select public.can_log_sheet()));
drop policy if exists machine_downtime_update on public.machine_downtime;
create policy machine_downtime_update on public.machine_downtime for update to authenticated
  using ((select public.can_log_sheet())) with check ((select public.can_log_sheet()));

do $$ declare t text; begin
  foreach t in array array['downtime_types','machine_downtime'] loop
    execute format('drop policy if exists viewer_read on public.%I', t);
    execute format('create policy viewer_read on public.%I for select to authenticated using ((select public.is_viewer_user()))', t);
    execute format('drop trigger if exists trg_block_viewer_writes on public.%I', t);
    execute format('create trigger trg_block_viewer_writes before insert or update or delete on public.%I for each statement execute function public.block_viewer_writes()', t);
  end loop;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime'
                  and schemaname = 'public' and tablename = 'machine_downtime') then
    alter publication supabase_realtime add table public.machine_downtime;
  end if;
end $$;
