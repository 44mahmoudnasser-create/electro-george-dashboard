-- ============================================================
-- DRAFT — Warehouse / Internal DC module core schema.
-- NOT APPLIED. Do not run against production until approved.
-- Companion to WAREHOUSE_MODULE_DESIGN.md.
-- ============================================================

-- ---------- Locations (Area > Rack > Shelf > Bin) ----------
create table if not exists public.wh_locations (
  id          bigint generated always as identity primary key,
  code        text not null unique check (code ~ '^[A-Z0-9-]{2,20}$'),
  name        text not null,
  parent_id   bigint references public.wh_locations(id),
  level       text not null check (level in ('AREA', 'RACK', 'SHELF', 'BIN', 'QUARANTINE')),
  status      text not null default 'ACTIVE' check (status in ('ACTIVE', 'INACTIVE', 'FULL')),
  capacity    numeric(14,3) check (capacity is null or capacity > 0),
  created_at  timestamptz not null default now(),
  constraint wh_loc_parent_rule check (
    (level = 'AREA' and parent_id is null)
    or (level <> 'AREA' and parent_id is not null)
    or (level = 'QUARANTINE' and parent_id is null)
  )
);

-- ---------- Item master (shared; reusable by purchasing later) ----------
create table if not exists public.wh_items (
  id           bigint generated always as identity primary key,
  code         text not null unique check (code = upper(code) and code !~ '\s'),
  name         text not null,
  unit         text not null,
  category     text,
  min_qty      numeric(14,3) not null default 0 check (min_qty >= 0),
  track_batch  boolean not null default false,
  track_serial boolean not null default false,
  inspection   boolean not null default false,
  status       text not null default 'ACTIVE' check (status in ('ACTIVE', 'INACTIVE')),
  created_at   timestamptz not null default now()
);

-- ---------- Documents (header + lines) ----------
create table if not exists public.wh_material_requests (
  id            bigint generated always as identity primary key,
  req_no        text not null unique,
  department    text not null,
  wo_id         bigint references public.work_orders(id),
  status        text not null default 'SUBMITTED'
                check (status in ('DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED',
                                  'PARTIALLY_ISSUED', 'ISSUED', 'RECEIVED', 'CANCELLED')),
  needed_date   date,
  notes         text,
  reject_reason text,
  requested_by  uuid default auth.uid(),
  reviewed_by   uuid,
  reviewed_at   timestamptz,
  created_at    timestamptz not null default now()
);

create table if not exists public.wh_material_request_lines (
  id                bigint generated always as identity primary key,
  request_id        bigint not null references public.wh_material_requests(id) on delete cascade,
  item_id           bigint not null references public.wh_items(id),
  qty_requested     numeric(14,3) not null check (qty_requested > 0),
  qty_reserved      numeric(14,3) not null default 0 check (qty_reserved >= 0),
  qty_issued        numeric(14,3) not null default 0 check (qty_issued >= 0),
  constraint wh_req_line_issue check (qty_issued <= qty_requested)
);

create table if not exists public.wh_documents (
  id               bigint generated always as identity primary key,
  doc_no           text not null unique,
  doc_type         text not null check (doc_type in ('RECEIVING', 'ISSUE', 'TRANSFER', 'RETURN', 'ADJUSTMENT', 'COUNT')),
  status           text not null default 'DRAFT'
                   check (status in ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'POSTED', 'REJECTED', 'CANCELLED')),
  source_type      text check (source_type in ('PURCHASING', 'PRODUCTION', 'INTERNAL_RETURN', 'DEPARTMENT', 'OTHER')),
  source_ref       bigint,                       -- purchase_items.id / wo_production_log.id (integration)
  department       text,
  request_id       bigint references public.wh_material_requests(id),
  from_location_id bigint references public.wh_locations(id),
  to_location_id   bigint references public.wh_locations(id),
  reason_code      text,
  notes            text,
  created_by       uuid default auth.uid(),
  approved_by      uuid,
  approved_at      timestamptz,
  posted_at        timestamptz,
  created_at       timestamptz not null default now()
);

create table if not exists public.wh_document_lines (
  id           bigint generated always as identity primary key,
  document_id  bigint not null references public.wh_documents(id) on delete cascade,
  item_id      bigint not null references public.wh_items(id),
  location_id  bigint references public.wh_locations(id),
  qty          numeric(14,3) not null check (qty > 0),
  batch_no     text not null default '',
  serial_no    text not null default ''
);

-- ---------- Inventory balance (written ONLY by post_wh_movement) ----------
create table if not exists public.wh_inventory (
  id            bigint generated always as identity primary key,
  item_id       bigint not null references public.wh_items(id),
  location_id   bigint not null references public.wh_locations(id),
  batch_no      text not null default '',
  serial_no     text not null default '',
  qty_on_hand   numeric(14,3) not null default 0 check (qty_on_hand >= 0),
  qty_reserved  numeric(14,3) not null default 0 check (qty_reserved >= 0),
  qty_available numeric(14,3) generated always as (qty_on_hand - qty_reserved) stored,
  updated_at    timestamptz not null default now(),
  unique (item_id, location_id, batch_no, serial_no),
  constraint wh_inv_reserved_le_onhand check (qty_reserved <= qty_on_hand)
);

-- ---------- Ledger (append-only) ----------
create table if not exists public.wh_transactions (
  id            bigint generated always as identity primary key,
  txn_type      text not null check (txn_type in ('RECEIVE', 'ISSUE', 'TRANSFER_OUT', 'TRANSFER_IN',
                                                  'RETURN_IN', 'ADJUST', 'COUNT_ADJUST', 'RESERVE', 'RELEASE')),
  affects       text not null check (affects in ('ON_HAND', 'RESERVED')),
  item_id       bigint not null references public.wh_items(id),
  location_id   bigint not null references public.wh_locations(id),
  batch_no      text not null default '',
  serial_no     text not null default '',
  qty_change    numeric(14,3) not null check (qty_change <> 0),
  qty_before    numeric(14,3) not null,
  qty_after     numeric(14,3) not null,
  document_id   bigint references public.wh_documents(id),
  reason        text,
  created_by    uuid default auth.uid(),
  created_at    timestamptz not null default now()
);

create or replace function public.wh_ledger_append_only()
returns trigger language plpgsql as $$
begin
  raise exception 'wh_transactions is append-only';
end;
$$;

drop trigger if exists wh_transactions_no_update on public.wh_transactions;
create trigger wh_transactions_no_update before update or delete on public.wh_transactions
  for each row execute function public.wh_ledger_append_only();

-- ---------- Stock counts ----------
create table if not exists public.wh_stock_counts (
  id                bigint generated always as identity primary key,
  count_no          text not null unique,
  count_type        text not null check (count_type in ('FULL', 'CYCLE')),
  status            text not null default 'DRAFT'
                    check (status in ('DRAFT', 'IN_PROGRESS', 'SUBMITTED', 'APPROVED', 'CANCELLED')),
  scope_location_id bigint references public.wh_locations(id),
  assigned_to       uuid,
  created_by        uuid default auth.uid(),
  approved_by       uuid,
  created_at        timestamptz not null default now()
);

create table if not exists public.wh_stock_count_lines (
  id            bigint generated always as identity primary key,
  count_id      bigint not null references public.wh_stock_counts(id) on delete cascade,
  item_id       bigint not null references public.wh_items(id),
  location_id   bigint not null references public.wh_locations(id),
  batch_no      text not null default '',
  serial_no     text not null default '',
  system_qty    numeric(14,3) not null,
  physical_qty  numeric(14,3) check (physical_qty is null or physical_qty >= 0),
  diff          numeric(14,3) generated always as (physical_qty - system_qty) stored
);

-- ---------- Settings ----------
create table if not exists public.wh_adjustment_reasons (
  code            text primary key,
  name            text not null,
  direction       text not null check (direction in ('IN', 'OUT', 'EITHER')),
  requires_approval boolean not null default true
);

create table if not exists public.wh_approval_settings (
  key            text primary key check (key in ('adjustment', 'count_approval', 'request_approval', 'return_verification', 'receiving_inspection')),
  enabled        boolean not null default true,
  threshold_qty  numeric(14,3),
  approver_roles text[] not null default '{manager}'
);

create table if not exists public.wh_role_permissions (
  role       text not null,
  permission text not null,
  primary key (role, permission)
);

-- ---------- Transaction engine ----------
create or replace function public.post_wh_movement(
  p_txn_type    text,
  p_affects     text,
  p_item_id     bigint,
  p_location_id bigint,
  p_batch_no    text,
  p_serial_no   text,
  p_delta       numeric,
  p_document_id bigint default null,
  p_reason      text default null
) returns bigint
language plpgsql security definer set search_path to 'public'
as $$
declare
  v_inv     public.wh_inventory;
  v_before  numeric;
  v_after   numeric;
  v_txn_id  bigint;
  v_loc     public.wh_locations;
begin
  if p_delta is null or p_delta = 0 then raise exception 'qty must be non-zero'; end if;
  if p_affects not in ('ON_HAND', 'RESERVED') then raise exception 'bad affects'; end if;

  select * into v_loc from public.wh_locations where id = p_location_id;
  if not found or v_loc.status = 'INACTIVE' then
    raise exception 'LOCATION_INACTIVE';
  end if;

  insert into public.wh_inventory (item_id, location_id, batch_no, serial_no)
  values (p_item_id, p_location_id, coalesce(p_batch_no, ''), coalesce(p_serial_no, ''))
  on conflict (item_id, location_id, batch_no, serial_no) do nothing;

  select * into v_inv from public.wh_inventory
   where item_id = p_item_id and location_id = p_location_id
     and batch_no = coalesce(p_batch_no, '') and serial_no = coalesce(p_serial_no, '')
   for update;

  if p_affects = 'ON_HAND' then
    v_before := v_inv.qty_on_hand;
    v_after  := v_before + p_delta;
    if v_after < 0 then raise exception 'INSUFFICIENT_STOCK: available %', v_inv.qty_available; end if;
    if v_after < v_inv.qty_reserved then raise exception 'INSUFFICIENT_STOCK: reserved would be exceeded'; end if;
    update public.wh_inventory set qty_on_hand = v_after, updated_at = now() where id = v_inv.id;
  else
    v_before := v_inv.qty_reserved;
    v_after  := v_before + p_delta;
    if v_after < 0 or v_after > v_inv.qty_on_hand then raise exception 'INSUFFICIENT_STOCK: reserve out of range'; end if;
    update public.wh_inventory set qty_reserved = v_after, updated_at = now() where id = v_inv.id;
  end if;

  insert into public.wh_transactions
    (txn_type, affects, item_id, location_id, batch_no, serial_no, qty_change, qty_before, qty_after, document_id, reason)
  values
    (p_txn_type, p_affects, p_item_id, p_location_id, coalesce(p_batch_no, ''), coalesce(p_serial_no, ''),
     p_delta, v_before, v_after, p_document_id, p_reason)
  returning id into v_txn_id;

  return v_txn_id;
end;
$$;

-- Only the engine writes balances and the ledger.
revoke all on public.wh_inventory from anon, authenticated;
revoke insert, update, delete on public.wh_transactions from anon, authenticated;

-- ---------- Row level security (read policies sketched; write policies per permission) ----------
alter table public.wh_locations           enable row level security;
alter table public.wh_items               enable row level security;
alter table public.wh_inventory           enable row level security;
alter table public.wh_transactions        enable row level security;
alter table public.wh_documents           enable row level security;
alter table public.wh_document_lines      enable row level security;
alter table public.wh_material_requests   enable row level security;
alter table public.wh_material_request_lines enable row level security;
alter table public.wh_stock_counts        enable row level security;
alter table public.wh_stock_count_lines   enable row level security;
alter table public.wh_approval_settings   enable row level security;
alter table public.wh_role_permissions    enable row level security;
alter table public.wh_adjustment_reasons  enable row level security;

-- Example: inventory is readable by users who hold 'view_inventory' for their role.
create or replace function public.wh_has_permission(p_permission text)
returns boolean language sql stable security definer set search_path to 'public'
as $$
  select exists (
    select 1 from public.wh_role_permissions p
    where p.role = current_user_role() and p.permission = p_permission);
$$;

drop policy if exists wh_inventory_read on public.wh_inventory;
create policy wh_inventory_read on public.wh_inventory
  for select to authenticated using (public.wh_has_permission('view_inventory'));

drop policy if exists wh_transactions_read on public.wh_transactions;
create policy wh_transactions_read on public.wh_transactions
  for select to authenticated using (public.wh_has_permission('view_inventory'));
