-- ============================================================
-- 040 — المخزن (Warehouse) — Phase 1: الأساس
-- Locations (Area > Rack > Shelf > Bin), item master, balances, ledger,
-- transaction engine, role permissions. Standalone (no links to purchasing/production yet).
-- Design: docs/warehouse/WAREHOUSE_MODULE_DESIGN.md
-- Safe to re-run.
-- ============================================================

-- ---------- Permissions per role ----------
create table if not exists public.wh_role_permissions (
  role       text not null,
  permission text not null,
  primary key (role, permission)
);

create or replace function public.wh_has_permission(p_permission text)
returns boolean
language sql stable security definer set search_path to 'public'
as $$
  select exists (
    select 1 from public.wh_role_permissions p
    where p.role = current_user_role() and p.permission = p_permission);
$$;

insert into public.wh_role_permissions (role, permission) values
  ('admin', 'view_inventory'),
  ('manager', 'view_inventory'),
  ('manager', 'manage_master'),
  ('warehouse', 'view_inventory'),
  ('warehouse', 'manage_master')
on conflict do nothing;

alter table public.wh_role_permissions enable row level security;
drop policy if exists wh_role_permissions_read on public.wh_role_permissions;
create policy wh_role_permissions_read on public.wh_role_permissions
  for select to authenticated using (true);

-- ---------- Locations (Area > Rack > Shelf > Bin, + Quarantine) ----------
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
    (level in ('AREA', 'QUARANTINE') and parent_id is null)
    or (level in ('RACK', 'SHELF', 'BIN') and parent_id is not null)
  )
);

create or replace function public.wh_check_location()
returns trigger language plpgsql set search_path to 'public'
as $$
declare
  v_parent_level text;
  v_expected text;
begin
  if new.parent_id is null then return new; end if;
  select level into v_parent_level from public.wh_locations where id = new.parent_id;
  v_expected := case new.level when 'RACK' then 'AREA' when 'SHELF' then 'RACK' when 'BIN' then 'SHELF' end;
  if v_parent_level is distinct from v_expected then
    raise exception 'LOCATION_PARENT: % must sit under %', new.level, v_expected;
  end if;
  return new;
end;
$$;

drop trigger if exists wh_locations_check_parent on public.wh_locations;
create trigger wh_locations_check_parent before insert or update on public.wh_locations
  for each row execute function public.wh_check_location();

-- ---------- Item master (shared; will be imported later) ----------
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

-- ---------- Balances (written ONLY by post_wh_movement) ----------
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
  document_id   bigint,                       -- documents table arrives in phase 2
  reason        text,
  created_by    uuid default auth.uid(),
  created_at    timestamptz not null default now()
);

create or replace function public.wh_ledger_append_only()
returns trigger language plpgsql set search_path to 'public'
as $$
begin
  raise exception 'wh_transactions is append-only';
end;
$$;

drop trigger if exists wh_transactions_no_update on public.wh_transactions;
create trigger wh_transactions_no_update before update or delete on public.wh_transactions
  for each row execute function public.wh_ledger_append_only();

-- ---------- Transaction engine: the ONLY writer of balances and ledger ----------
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
  v_batch   text := coalesce(p_batch_no, '');
  v_serial  text := coalesce(p_serial_no, '');
begin
  if p_delta is null or p_delta = 0 then raise exception 'QTY_ZERO'; end if;
  if p_affects not in ('ON_HAND', 'RESERVED') then raise exception 'BAD_AFFECTS'; end if;

  select * into v_loc from public.wh_locations where id = p_location_id;
  if not found or v_loc.status = 'INACTIVE' then raise exception 'LOCATION_INACTIVE'; end if;

  insert into public.wh_inventory (item_id, location_id, batch_no, serial_no)
  values (p_item_id, p_location_id, v_batch, v_serial)
  on conflict (item_id, location_id, batch_no, serial_no) do nothing;

  select * into v_inv from public.wh_inventory
   where item_id = p_item_id and location_id = p_location_id
     and batch_no = v_batch and serial_no = v_serial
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
    (p_txn_type, p_affects, p_item_id, p_location_id, v_batch, v_serial, p_delta, v_before, v_after, p_document_id, p_reason)
  returning id into v_txn_id;

  return v_txn_id;
end;
$$;

-- Nobody writes balances or ledger directly
revoke all on public.wh_inventory from anon, authenticated;
revoke insert, update, delete on public.wh_transactions from anon, authenticated;

-- ---------- RLS ----------
alter table public.wh_locations    enable row level security;
alter table public.wh_items        enable row level security;
alter table public.wh_inventory    enable row level security;
alter table public.wh_transactions enable row level security;

drop policy if exists wh_locations_read on public.wh_locations;
create policy wh_locations_read on public.wh_locations
  for select to authenticated using (public.wh_has_permission('view_inventory'));
drop policy if exists wh_locations_write on public.wh_locations;
create policy wh_locations_write on public.wh_locations
  for all to authenticated
  using (public.wh_has_permission('manage_master'))
  with check (public.wh_has_permission('manage_master'));

drop policy if exists wh_items_read on public.wh_items;
create policy wh_items_read on public.wh_items
  for select to authenticated using (public.wh_has_permission('view_inventory'));
drop policy if exists wh_items_write on public.wh_items;
create policy wh_items_write on public.wh_items
  for all to authenticated
  using (public.wh_has_permission('manage_master'))
  with check (public.wh_has_permission('manage_master'));

drop policy if exists wh_inventory_read on public.wh_inventory;
create policy wh_inventory_read on public.wh_inventory
  for select to authenticated using (public.wh_has_permission('view_inventory'));

drop policy if exists wh_transactions_read on public.wh_transactions;
create policy wh_transactions_read on public.wh_transactions
  for select to authenticated using (public.wh_has_permission('view_inventory'));
