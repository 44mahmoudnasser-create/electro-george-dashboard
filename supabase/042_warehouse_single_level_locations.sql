-- ============================================================
-- 042 — المخزن: مكان تخزين واحد بكود (بدل منطقة / رف / شيلف / بن)
-- الكود نفسه بيعبر عن المكان (مثال: A-R1-S2-B3).
-- حجر المرتجعات بيفضل نوع منفصل.
-- المواقع الحالية بتتحول لـ "مكان تخزين" من غير أب، والرصيد مابيتغيرش.
-- Safe to re-run.
-- ============================================================

-- 1) حول كل أماكن التخزين لمستوى واحد
update public.wh_locations
   set level = 'STORAGE', parent_id = null
 where level in ('AREA', 'RACK', 'SHELF', 'BIN');

-- 2) شيل قواعد الهيكل القديم
drop trigger if exists wh_locations_check_parent on public.wh_locations;
drop function if exists public.wh_check_location();
alter table public.wh_locations drop constraint if exists wh_loc_parent_rule;
alter table public.wh_locations drop column if exists parent_id;

-- 3) المستويات الجديدة: مكان تخزين أو حجر مرتجعات
alter table public.wh_locations drop constraint if exists wh_locations_level_check;
alter table public.wh_locations add constraint wh_locations_level_check
  check (level in ('STORAGE', 'QUARANTINE'));
