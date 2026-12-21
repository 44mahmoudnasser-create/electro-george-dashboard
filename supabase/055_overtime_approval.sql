-- ============================================================
-- 055 — اعتماد العمل الإضافي من المدير
-- - السكرتارية بتعلّم "عمل إضافي" من صفحة الحضور ← الطلب بيبقى "pending".
-- - المدير بيراجع كل الطلبات من صفحة /overtime: يضيف فنيين أو يشيل،
--   وبعدين يعتمد. المعتمد بيبقى has_overtime = true، والمرفوض بيرجع زي ما كان
--   (has_overtime = false) وحالته "rejected".
-- - has_overtime = true معناها "عمل إضافي معتمد" بس، فكل التقارير القديمة
--   (كشف العمل الإضافي، كارت الساعات، صفحة الفني) بتعد المعتمد بس.
-- Safe to re-run.
-- ============================================================

alter table public.overtime add column if not exists status text;
alter table public.overtime add column if not exists requested_by uuid references auth.users(id) on delete set null;
alter table public.overtime add column if not exists requested_at timestamptz;
alter table public.overtime add column if not exists decided_by uuid references auth.users(id) on delete set null;
alter table public.overtime add column if not exists decided_at timestamptz;

alter table public.overtime drop constraint if exists overtime_status_check;
alter table public.overtime add constraint overtime_status_check
  check (status is null or status in ('pending', 'approved', 'rejected'));

-- العمل الإضافي الموجود قبل كده يعتبر معتمد
update public.overtime set status = 'approved' where has_overtime and status is null;

create index if not exists overtime_status_idx on public.overtime (status, date) where status is not null;

-- ───────────── حماية: غير المدير ما يقدرش يعتمد ─────────────
create or replace function public.guard_overtime()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return new; end if;   -- SQL Editor / service role

  if public.current_user_role() = 'manager' then
    if new.has_overtime then
      if tg_op = 'INSERT' or old.status is distinct from 'approved' then
        new.status := 'approved';
        new.decided_by := auth.uid();
        new.decided_at := now();
      end if;
    elsif new.status = 'approved' then
      new.status := null;                              -- المدير شال العلامة
    end if;
    return new;
  end if;

  -- غير المدير: المعتمد مقفول
  if tg_op = 'UPDATE' and old.status = 'approved' then
    if new.has_overtime is distinct from old.has_overtime or new.status is distinct from old.status then
      raise exception 'العمل الإضافي المعتمد لا يعدّله إلا المدير';
    end if;
    return new;
  end if;

  -- بيانات القرار ما تتغيرش من غير المدير
  if tg_op = 'INSERT' then
    new.decided_by := null; new.decided_at := null;
  else
    new.decided_by := old.decided_by; new.decided_at := old.decided_at;
  end if;

  if new.has_overtime then
    -- العلامة من السكرتارية = طلب بانتظار الاعتماد
    new.has_overtime := false;
    new.status := 'pending';
    new.requested_by := auth.uid();
    new.requested_at := now();
    new.decided_by := null;
    new.decided_at := null;
  elsif new.status is not null and new.status <> 'pending'
        and (tg_op = 'INSERT' or new.status is distinct from old.status) then
    raise exception 'اعتماد العمل الإضافي للمدير فقط';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_overtime on public.overtime;
create trigger trg_guard_overtime
  before insert or update on public.overtime
  for each row execute function public.guard_overtime();

-- ───────────── قرار المدير على يوم: اعتماد + رفض في عملية واحدة ─────────────
-- p_approve: الفنيين المعتمدين (طلبات أو إضافات من المدير)
-- p_reject:  الطلبات المرفوضة (بترجع has_overtime = false)
create or replace function public.review_overtime(p_date date, p_approve bigint[], p_reject bigint[])
returns void language plpgsql security invoker set search_path = public as $$
begin
  if public.current_user_role() is distinct from 'manager' then
    raise exception 'اعتماد العمل الإضافي للمدير فقط';
  end if;

  insert into public.overtime (tech_id, date, has_overtime)
  select t, p_date, true from unnest(coalesce(p_approve, '{}')) as t
  on conflict (tech_id, date) do update set has_overtime = true;

  update public.overtime
     set has_overtime = false, status = 'rejected', decided_by = auth.uid(), decided_at = now()
   where date = p_date
     and tech_id = any(coalesce(p_reject, '{}'))
     and status = 'pending';
end;
$$;

revoke all on function public.review_overtime(date, bigint[], bigint[]) from public, anon;
grant execute on function public.review_overtime(date, bigint[], bigint[]) to authenticated;
