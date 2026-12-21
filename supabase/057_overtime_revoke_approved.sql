-- ============================================================
-- 057 — المدير يقدر يشيل فني بعد الاعتماد
-- - review_overtime: p_reject بقت بتشمل المعتمد كمان (مش الطلبات بس).
--   الفني المشال بيرجع has_overtime = false وحالته "rejected".
-- Safe to re-run.
-- ============================================================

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
     and status in ('pending', 'approved');
end;
$$;
