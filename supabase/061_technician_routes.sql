-- ============================================================
-- 061 — خطوط السير المعتمدة
-- خط السير لازم يكون واحد من القائمة دي (أو فاضي).
-- القيم القديمة اللي لسه مش متحددة (صفط اللبن، المنيب) بتفضل زي ما هي
-- لحد ما حد يغيرها — القيد بيشتغل بس لما خط السير نفسه يتغير.
-- لازم القائمة تفضل زي lib/routes.ts
-- Safe to re-run.
-- ============================================================

create or replace function public.allowed_routes()
returns text[] language sql immutable as $$
  select array[
    'الهرم', 'ناهية كرداسة', 'فيصل', 'مصر الجديدة', 'المرج', 'شبرا مظلات', 'حلوان',
    'عمرانية', 'اوسيم', 'المنصورية', 'شبرا ميدان لبنان', 'الرحاب', 'أكتوبر'
  ]::text[];
$$;

create or replace function public.check_technician_route()
returns trigger language plpgsql set search_path = public as $$
begin
  new.route := nullif(btrim(new.route), '');
  if new.route is not null
     and (tg_op = 'INSERT' or new.route is distinct from old.route)
     and not (new.route = any(public.allowed_routes())) then
    raise exception 'خط السير "%" مش من القائمة المعتمدة', new.route;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_check_technician_route on public.technicians;
create trigger trg_check_technician_route
  before insert or update of route on public.technicians
  for each row execute function public.check_technician_route();

-- تصحيح البيانات القديمة (اتنفذ مرة واحدة)
update public.technicians set route = case btrim(route)
    when 'أوسيم' then 'اوسيم' when 'منصوريه' then 'المنصورية' when 'منصورية' then 'المنصورية'
    when 'مصر الجديده' then 'مصر الجديدة' when 'كرداسة' then 'ناهية كرداسة'
    when 'الشادر' then 'شبرا مظلات' when 'أحمد حلمي' then 'شبرا مظلات'
    else btrim(route) end
  where route is not null and route <> btrim(route)
     or btrim(route) in ('أوسيم','منصوريه','منصورية','مصر الجديده','كرداسة','الشادر','أحمد حلمي');
update public.technicians set route = 'شبرا ميدان لبنان' where id in (1, 2, 80) and btrim(route) = 'شبرا';
update public.technicians set route = 'شبرا مظلات' where btrim(route) = 'شبرا';
