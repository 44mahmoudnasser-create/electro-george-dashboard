-- ============================================================
-- 069 — منع الزوار (من غير تسجيل دخول) من قراءة wh_item_last_receipt
-- الـ view بيتخطى RLS، وكان مقروء لـ anon. المستخدم المسجّل زي ما هو.
-- Safe to re-run.
-- ============================================================
revoke all on public.wh_item_last_receipt from anon, public;
grant select on public.wh_item_last_receipt to authenticated;
