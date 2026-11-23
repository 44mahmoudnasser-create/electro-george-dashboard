-- ============================================================
-- 049 — رقم القطعة unique + تاريخ آخر استلام للصنف
-- • part_no: مفيش صنفين ليهم نفس رقم القطعة (الفاضي/null مسموح)
-- • wh_item_last_receipt: آخر وقت اتعمل فيه استلام للصنف (بتتحسب منها عمر الشراء والربع)
-- Safe to re-run.
-- ============================================================

create unique index if not exists wh_items_part_no_key
  on public.wh_items (part_no)
  where part_no is not null;

create or replace view public.wh_item_last_receipt as
  select item_id, max(created_at) as received_at
    from public.wh_transactions
   where txn_type = 'RECEIVE'
   group by item_id;

grant select on public.wh_item_last_receipt to authenticated;
