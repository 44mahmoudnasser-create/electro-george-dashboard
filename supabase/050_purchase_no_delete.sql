-- ============================================================
-- 050 — منع حذف أوامر الشراء وبنودها بعد إضافتها
-- • أي DELETE على purchase_orders أو purchase_items بيترفض لأي مستخدم (حتى المدير)
-- • الاستثناء الوحيد: حذف أمر شغل كامل من delete_work_order (027)،
--   اللي بيفعّل eg.wo_sync وبيحذف أوامر الشراء التابعة للأمر
-- Safe to re-run.
-- ============================================================

create or replace function public.block_purchase_delete()
returns trigger language plpgsql as $$
begin
  if coalesce(current_setting('eg.wo_sync', true), '') = 'on' then
    return old;   -- جوه delete_work_order
  end if;
  raise exception 'لا يمكن حذف أوامر الشراء أو بنودها بعد إضافتها';
end $$;

drop trigger if exists purchase_orders_no_delete on public.purchase_orders;
create trigger purchase_orders_no_delete before delete on public.purchase_orders
  for each row execute function public.block_purchase_delete();

drop trigger if exists purchase_items_no_delete on public.purchase_items;
create trigger purchase_items_no_delete before delete on public.purchase_items
  for each row execute function public.block_purchase_delete();
