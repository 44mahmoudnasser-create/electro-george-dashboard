-- ============================================================
-- 047 — توحيد قيمة القسم في كل الجداول على كود واحد (من جدول departments)
-- • بيحوّل كل القيم القديمة (كهربا، assembly، sheet، design office ...) للكود الثابت
-- • القيم اللي مالهاش تطابق (زي resigned) بتفضل زي ما هي
-- • قيم null بتفضل null
-- • بيضيف PURCHASE و SUPPLYCHAIN و SUPMANAGER لجدول departments (active=false عشان ماتتضافش لأوامر الشغل)
-- • الفنيين و department_groups الأول: تريجر department_groups بيقارن قسم المشرف بقسم المجموعة
-- Safe to re-run.
-- ============================================================

-- 1) أقسام الشراء وسلسلة الإمداد (مش أقسام تجميع، فمش بتدخل في أوامر الشغل)
insert into public.departments (code, name_ar, aliases, active, sort_no, in_wo_checks) values
  ('PURCHASE',    'المشتريات',          array['PURCHASE','purchase','المشتريات'],         false, 20, false),
  ('SUPPLYCHAIN', 'سلسلة الإمداد',       array['SUPPLYCHAIN','supplychain','سلسلة الإمداد'], false, 21, false),
  ('SUPMANAGER',  'مدير سلسلة الإمداد',  array['SUPMANAGER','supmanager'],                 false, 22, false)
on conflict (code) do nothing;

-- 2) تنظيف المسافات والتحويل للكود الثابت (بالترتيب ده)
do $$
declare r record;
begin
  for r in
    select * from (values
      ('technicians','department'), ('department_groups','department'),
      ('activity_log','department'), ('app_users','department'), ('assembly_groups','department_code'),
      ('custody','department'), ('daily_productivity','department'),
      ('files','department'), ('machines','department'), ('purchase_orders','department'),
      ('purchases','department'), ('skills','department'),
      ('tools','department'), ('wh_documents','department'), ('wh_material_requests','department'),
      ('wo_bom_items','department'), ('wo_status_history','department'), ('work_orders','department')
    ) as t(tbl, col)
  loop
    -- شيل المسافات و \r\n من البداية والنهاية
    execute format(
      'update public.%I set %I = regexp_replace(%I, ''^\s+|\s+$'', '''', ''g'') where %I ~ ''^\s|\s$''',
      r.tbl, r.col, r.col, r.col);

    -- حوّل كل قيمة معروفة للكود الثابت (القيم اللي مالهاش تطابق زي resigned بتفضل زي ما هي)
    execute format(
      'update public.%I set %I = public.resolve_department(%I) where public.resolve_department(%I) is not null and %I is distinct from public.resolve_department(%I)',
      r.tbl, r.col, r.col, r.col, r.col, r.col);
  end loop;
end $$;
