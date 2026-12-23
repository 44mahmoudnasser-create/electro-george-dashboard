-- ============================================================
-- 070 — قسم النقل (Transport): عرض صفحة العمل الإضافي والبيات فقط + إشعارات
-- - أي مستخدم قسمه Transport (أو دوره transport) غير المدير: ممنوع يكتب في أي جدول،
--   ما عدا push_subscriptions (تفعيل الإشعارات على جهازه).
-- - overtime_events: كل اعتماد، أو إلغاء بعد الاعتماد، من أي شاشة. بيتبعت منها
--   الإشعار في app/api/overtime/notify (service role بس، فمفيش سياسات عن قصد).
-- Safe to re-run.
-- ============================================================

create or replace function public.is_transport_user()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.app_users u
                  where u.id = auth.uid() and u.role <> 'manager'
                    and (u.role = 'transport' or lower(btrim(u.department)) = 'transport'));
$$;

create or replace function public.block_viewer_writes()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return null; end if;
  if public.is_transport_user() then
    -- النقل: عرض فقط، ومسموح له يفعّل الإشعارات على جهازه بس
    if tg_table_name = 'push_subscriptions' then return null; end if;
    raise exception 'حساب عرض فقط — لا يمكن الحفظ أو التعديل' using errcode = '42501';
  end if;
  if not public.is_viewer_user() then return null; end if;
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

-- overtime و bayat مقروءين لكل المسجلين؛ ناقص أسماء الفنيين وخطوط السير
drop policy if exists technicians_transport_read on public.technicians;
create policy technicians_transport_read on public.technicians for select to authenticated
  using ((select public.is_transport_user()));

drop policy if exists transport_no_insert on storage.objects;
create policy transport_no_insert on storage.objects as restrictive for insert to authenticated
  with check (not (select public.is_transport_user()));
drop policy if exists transport_no_update on storage.objects;
create policy transport_no_update on storage.objects as restrictive for update to authenticated
  using (not (select public.is_transport_user()));
drop policy if exists transport_no_delete on storage.objects;
create policy transport_no_delete on storage.objects as restrictive for delete to authenticated
  using (not (select public.is_transport_user()));

create table if not exists public.overtime_events (
  id         bigserial primary key,
  kind       text not null check (kind in ('overtime','bayat')),
  action     text not null check (action in ('approved','removed')),
  date       date not null,
  tech_id    bigint not null,
  tech_name  text not null,
  route      text,
  created_at timestamptz not null default now(),
  sent_at    timestamptz
);
create index if not exists overtime_events_unsent_idx on public.overtime_events (id) where sent_at is null;
alter table public.overtime_events enable row level security;

create or replace function public.log_overtime_event()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_flag text := case tg_table_name when 'bayat' then 'has_bayat' else 'has_overtime' end;
  v_was  boolean := false;
  v_is   boolean := false;
  v_tech bigint;
  v_date date;
begin
  if tg_op <> 'INSERT' then
    v_was := coalesce((to_jsonb(old) ->> v_flag)::boolean, false); v_tech := old.tech_id; v_date := old.date;
  end if;
  if tg_op <> 'DELETE' then
    v_is := coalesce((to_jsonb(new) ->> v_flag)::boolean, false); v_tech := new.tech_id; v_date := new.date;
  end if;
  if v_was = v_is then return null; end if;

  insert into public.overtime_events (kind, action, date, tech_id, tech_name, route)
  select tg_table_name, case when v_is then 'approved' else 'removed' end, v_date, t.id, t.name, nullif(btrim(t.route), '')
    from public.technicians t where t.id = v_tech;
  return null;
end;
$$;
revoke execute on function public.log_overtime_event() from public, anon, authenticated;
revoke execute on function public.is_transport_user() from public, anon;
grant execute on function public.is_transport_user() to authenticated, service_role;

drop trigger if exists trg_log_overtime_event on public.overtime;
create trigger trg_log_overtime_event after insert or update or delete on public.overtime
  for each row execute function public.log_overtime_event();
drop trigger if exists trg_log_overtime_event on public.bayat;
create trigger trg_log_overtime_event after insert or update or delete on public.bayat
  for each row execute function public.log_overtime_event();
