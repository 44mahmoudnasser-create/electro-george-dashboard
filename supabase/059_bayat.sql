-- ============================================================
-- 059 — البيات (زي العمل الإضافي بالظبط)
-- - السكرتارية بتعلّم "بيات" من صفحة الحضور ← طلب "pending".
-- - المدير بيعتمد من صفحة /overtime (تبويب البيات): يضيف، يشيل، يلغي خط سير.
-- - has_bayat = true معناها "بيات معتمد" بس.
-- Safe to re-run.
-- ============================================================

create table if not exists public.bayat (
  id           bigserial primary key,
  tech_id      bigint not null references public.technicians(id) on delete cascade,
  date         date not null,
  has_bayat    boolean not null default false,
  status       text check (status is null or status in ('pending', 'approved', 'rejected')),
  requested_by uuid references auth.users(id) on delete set null,
  requested_at timestamptz,
  decided_by   uuid references auth.users(id) on delete set null,
  decided_at   timestamptz,
  created_at   timestamptz not null default now(),
  unique (tech_id, date)
);
create index if not exists bayat_status_idx on public.bayat (status, date) where status is not null;

alter table public.bayat enable row level security;

drop policy if exists bayat_read on public.bayat;
create policy bayat_read on public.bayat for select to authenticated using (true);
drop policy if exists bayat_insert on public.bayat;
create policy bayat_insert on public.bayat for insert to authenticated with check (true);
drop policy if exists bayat_update on public.bayat;
create policy bayat_update on public.bayat for update to authenticated using (true) with check (true);
drop policy if exists bayat_delete on public.bayat;
create policy bayat_delete on public.bayat for delete to authenticated using (public.is_manager_user());

-- ───────────── حماية: غير المدير ما يقدرش يعتمد (نفس قواعد العمل الإضافي) ─────────────
create or replace function public.guard_bayat()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return new; end if;

  if public.current_user_role() = 'manager' then
    if new.has_bayat then
      if tg_op = 'INSERT' or old.status is distinct from 'approved' then
        new.status := 'approved';
        new.decided_by := auth.uid();
        new.decided_at := now();
      end if;
    elsif new.status = 'approved' then
      new.status := null;
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' and old.status = 'approved' then
    if new.has_bayat is distinct from old.has_bayat or new.status is distinct from old.status then
      raise exception 'البيات المعتمد لا يعدّله إلا المدير';
    end if;
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.decided_by := null; new.decided_at := null;
  else
    new.decided_by := old.decided_by; new.decided_at := old.decided_at;
  end if;

  if new.has_bayat then
    new.has_bayat := false;
    new.status := 'pending';
  end if;

  if new.status = 'pending' then
    if tg_op = 'INSERT' or old.status is distinct from 'pending' then
      new.requested_by := auth.uid();
      new.requested_at := now();
      new.decided_by := null;
      new.decided_at := null;
    else
      new.requested_by := old.requested_by;
      new.requested_at := old.requested_at;
    end if;
  elsif new.status is not null
        and (tg_op = 'INSERT' or new.status is distinct from old.status) then
    raise exception 'اعتماد البيات للمدير فقط';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_bayat on public.bayat;
create trigger trg_guard_bayat
  before insert or update on public.bayat
  for each row execute function public.guard_bayat();

-- ───────────── قرار المدير على يوم ─────────────
create or replace function public.review_bayat(p_date date, p_approve bigint[], p_reject bigint[])
returns void language plpgsql security invoker set search_path = public as $$
begin
  if public.current_user_role() is distinct from 'manager' then
    raise exception 'اعتماد البيات للمدير فقط';
  end if;

  insert into public.bayat (tech_id, date, has_bayat)
  select t, p_date, true from unnest(coalesce(p_approve, '{}')) as t
  on conflict (tech_id, date) do update set has_bayat = true;

  update public.bayat
     set has_bayat = false, status = 'rejected', decided_by = auth.uid(), decided_at = now()
   where date = p_date
     and tech_id = any(coalesce(p_reject, '{}'))
     and status in ('pending', 'approved');
end;
$$;

revoke all on function public.review_bayat(date, bigint[], bigint[]) from public, anon;
grant execute on function public.review_bayat(date, bigint[], bigint[]) to authenticated;

-- حساب "عرض فقط" (058): يقرا وما يكتبش
drop policy if exists viewer_read on public.bayat;
create policy viewer_read on public.bayat for select to authenticated using ((select public.is_viewer_user()));
drop trigger if exists trg_block_viewer_writes on public.bayat;
create trigger trg_block_viewer_writes before insert or update or delete on public.bayat
  for each statement execute function public.block_viewer_writes();
