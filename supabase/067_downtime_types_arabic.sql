-- ============================================================
-- 067 — أسماء أنواع الأعطال بالعربي
-- بيغيّر الأسماء الإنجليزية الأصلية (066) بس؛ أي اسم عدّله المدير بيفضل زي ما هو.
-- Safe to re-run.
-- ============================================================
update public.downtime_types t set name = v.ar
  from (values
    ('Mechanical', null, 'عطل ميكانيكي'),
    ('Electrical', null, 'عطل كهربائي'),
    ('Hydraulic / Pneumatic', null, 'هيدروليك / هواء'),
    ('Planned Maintenance', null, 'صيانة مخططة / نظافة'),
    ('No Operator', null, 'عدم وجود مشغّل'),
    ('No Material / Order', null, 'عدم وجود خامة / أمر شغل'),
    ('Setup / Change Job', null, 'تجهيز / تغيير شغلة'),
    ('Quality / Rework', null, 'جودة / إعادة تشغيل'),
    ('Other', null, 'أخرى'),
    ('Tool Change / Damage', 'punch', 'تغيير / تلف العدة'),
    ('Sheet Jam / Clamp Fault', 'punch', 'انحشار الصاج / عطل الكلامب'),
    ('Nozzle / Lens / Beam', 'laser', 'النوزل / العدسة / ضبط الشعاع'),
    ('Gas / Chiller / Extraction', 'laser', 'الغاز / التشيلر / الشفط'),
    ('Blade Change / Adjustment', 'shear', 'تغيير / ضبط السكينة'),
    ('Back Gauge Fault', 'shear', 'عطل المحدد الخلفي'),
    ('Die Change / Angle Adjustment', 'press_brake', 'تغيير الإسطمبة / ضبط الزاوية'),
    ('Back Gauge Fault', 'press_brake', 'عطل المحدد الخلفي'),
    ('Wire / Gas / Tip Change', 'welding', 'تغيير السلك / الغاز / التيب'),
    ('Welding Machine / Cooling Fault', 'welding', 'عطل ماكينة اللحام / التبريد')
  ) as v(en, mt, ar)
 where t.name = v.en and t.machine_type is not distinct from v.mt;
