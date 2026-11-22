-- ============================================================
-- 045 — فريق الشراء بالدور (مش بالقسم بس)
-- المستخدم اللي دوره purchase، أو قسمه purchase / supmanager، بياخد صلاحيات فريق الشراء.
-- Safe to re-run.
-- ============================================================

create or replace function public.is_purchase_team()
returns boolean
language sql stable security definer set search_path to 'public'
as $$
  select current_user_role() = 'purchase'
      or lower(coalesce(my_department(), '')) in ('purchase', 'supmanager');
$$;
