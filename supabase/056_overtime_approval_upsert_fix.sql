-- ============================================================
-- 056 — إصلاح طلب العمل الإضافي لما الصف موجود قبل كده
-- - صفحة الحضور بتحفظ بـ upsert. لو الصف موجود، الـ UPDATE بياخد القيم
--   بعد trigger الـ INSERT (has_overtime = false) والحالة ماكانتش ضمن
--   الأعمدة، فالطلب ماكانش بيتسجل.
-- - دلوقتي الصفحة بتبعت status صريح ("pending" من السكرتارية)،
--   والـ trigger بيسجل اللي طلب ووقت الطلب في الـ UPDATE كمان.
-- Safe to re-run.
-- ============================================================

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

  -- العلامة من غير المدير = طلب بانتظار الاعتماد (عمرها ما تبقى معتمدة)
  if new.has_overtime then
    new.has_overtime := false;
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
    raise exception 'اعتماد العمل الإضافي للمدير فقط';
  end if;
  return new;
end;
$$;
