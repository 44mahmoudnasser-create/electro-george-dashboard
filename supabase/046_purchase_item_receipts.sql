-- ============================================================
-- 046 — سجل التوريدات: كل مرة بيتسجل توريد لبند بيتحفظ كصف مستقل
-- Safe to re-run.
-- ============================================================

create table if not exists public.purchase_item_receipts (
  id               bigint generated always as identity primary key,
  purchase_item_id bigint not null references public.purchase_items(id) on delete cascade,
  qty              numeric not null check (qty > 0),
  received_on      date not null default current_date,
  created_by       uuid default auth.uid(),
  created_at       timestamptz not null default now()
);

alter table public.purchase_item_receipts enable row level security;

drop policy if exists pir_read on public.purchase_item_receipts;
create policy pir_read on public.purchase_item_receipts
  for select to authenticated using (true);

-- التوريد بيتسجل بس من اللي عندهم صلاحية الاستلام (المدير وفريق الشراء)
drop policy if exists pir_insert on public.purchase_item_receipts;
create policy pir_insert on public.purchase_item_receipts
  for insert to authenticated
  with check (public.can_receive_purchases());

-- التوريدات اللي اتسجلت قبل السجل ده: صف واحد لكل بند فيه كمية مستلمة
insert into public.purchase_item_receipts (purchase_item_id, qty, received_on)
select pi.id, pi.received_qty, coalesce(pi.supply_date, current_date)
  from public.purchase_items pi
 where pi.received_qty > 0
   and not exists (select 1 from public.purchase_item_receipts r where r.purchase_item_id = pi.id);
