-- ============================================================
-- 060 — قيود العمل الإضافي والبيات
-- 1) الغائب ما ينفعش يتسجل له عمل إضافي أو بيات.
--    - لو اتسجل غياب لفني عليه طلب (pending) بيتشال تلقائي.
--    - لو عليه عمل إضافي/بيات معتمد: المدير بس يقدر يسجله غياب (وبيتشال المعتمد).
-- 2) مينفعش نفس الفني يبقى عليه عمل إضافي وبيات في نفس اليوم.
-- "نشط" = معتمد (has_*) أو بانتظار الاعتماد (pending).
-- Safe to re-run.
-- ============================================================

create or replace function public.check_ot_bayat_rules()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_active boolean;
  v_name text;
begin
  if tg_table_name = 'overtime' then
    v_active := new.has_overtime or new.status = 'pending';
  else
    v_active := new.has_bayat or new.status = 'pending';
  end if;
  if not coalesce(v_active, false) then return new; end if;

  select name into v_name from public.technicians where id = new.tech_id;

  if exists (select 1 from public.attendance a
              where a.tech_id = new.tech_id and a.date = new.date and a.status = 'غياب') then
    raise exception '% غائب يوم % — لا يمكن تسجيل عمل إضافي أو بيات للغائب', coalesce(v_name, 'الفني'), new.date;
  end if;

  if tg_table_name = 'overtime' then
    if exists (select 1 from public.bayat b
                where b.tech_id = new.tech_id and b.date = new.date and (b.has_bayat or b.status = 'pending')) then
      raise exception '% عليه بيات يوم % — لا يمكن تسجيل عمل إضافي وبيات في نفس اليوم', coalesce(v_name, 'الفني'), new.date;
    end if;
  else
    if exists (select 1 from public.overtime o
                where o.tech_id = new.tech_id and o.date = new.date and (o.has_overtime or o.status = 'pending')) then
      raise exception '% عليه عمل إضافي يوم % — لا يمكن تسجيل عمل إضافي وبيات في نفس اليوم', coalesce(v_name, 'الفني'), new.date;
    end if;
  end if;
  return new;
end;
$$;

-- الاسم بيبدأ بـ zz علشان يشتغل بعد trigger الحماية (يشوف القيم النهائية)
drop trigger if exists trg_zz_ot_bayat_rules on public.overtime;
create trigger trg_zz_ot_bayat_rules
  before insert or update on public.overtime
  for each row execute function public.check_ot_bayat_rules();
drop trigger if exists trg_zz_ot_bayat_rules on public.bayat;
create trigger trg_zz_ot_bayat_rules
  before insert or update on public.bayat
  for each row execute function public.check_ot_bayat_rules();

-- تسجيل غياب: يشيل الطلبات، والمعتمد للمدير بس
create or replace function public.clear_ot_bayat_on_absence()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_name text;
begin
  if new.status is distinct from 'غياب' then return new; end if;

  if auth.uid() is not null and public.current_user_role() is distinct from 'manager'
     and (exists (select 1 from public.overtime o where o.tech_id = new.tech_id and o.date = new.date and o.has_overtime)
          or exists (select 1 from public.bayat b where b.tech_id = new.tech_id and b.date = new.date and b.has_bayat)) then
    select name into v_name from public.technicians where id = new.tech_id;
    raise exception '% عليه عمل إضافي أو بيات معتمد يوم % — المدير بس يقدر يسجله غياب', coalesce(v_name, 'الفني'), new.date;
  end if;

  update public.overtime set has_overtime = false, status = null
   where tech_id = new.tech_id and date = new.date and (has_overtime or status = 'pending');
  update public.bayat set has_bayat = false, status = null
   where tech_id = new.tech_id and date = new.date and (has_bayat or status = 'pending');
  return new;
end;
$$;

drop trigger if exists trg_clear_ot_bayat_on_absence on public.attendance;
create trigger trg_clear_ot_bayat_on_absence
  after insert or update of status on public.attendance
  for each row execute function public.clear_ot_bayat_on_absence();
