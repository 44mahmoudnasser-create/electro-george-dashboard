-- ============================================================
-- 041 — المخزن — Phase 2: الاستلام، طلبات الصرف، الصرف، التحويل، المرتجعات
-- Also closes a phase-1 gap: post_wh_movement was callable by anon/authenticated.
-- All stock writes now go through permission-checked functions below.
-- Safe to re-run.
-- ============================================================

-- ---------- 0) Close the gap: nobody calls the engine directly ----------
revoke all on function public.post_wh_movement(text, text, bigint, bigint, text, text, numeric, bigint, text)
  from public, anon, authenticated;

-- ---------- 1) Permissions for phase 2 ----------
insert into public.wh_role_permissions (role, permission) values
  ('manager',   'receive'),
  ('manager',   'request_create'),
  ('manager',   'request_review'),
  ('manager',   'issue'),
  ('manager',   'transfer'),
  ('manager',   'return_create'),
  ('manager',   'return_verify'),
  ('warehouse', 'receive'),
  ('warehouse', 'request_review'),
  ('warehouse', 'issue'),
  ('warehouse', 'transfer'),
  ('warehouse', 'return_verify'),
  ('admin',     'request_create'),
  ('admin',     'return_create'),
  ('secretary', 'request_create'),
  ('secretary', 'return_create')
on conflict do nothing;

create sequence if not exists public.wh_doc_seq;

-- ---------- 2) Documents ----------
create table if not exists public.wh_documents (
  id               bigint generated always as identity primary key,
  doc_no           text not null unique,
  doc_type         text not null check (doc_type in ('RECEIVING', 'ISSUE', 'TRANSFER', 'RETURN', 'RETURN_VERIFY')),
  department       text,
  request_id       bigint,
  from_location_id bigint references public.wh_locations(id),
  to_location_id   bigint references public.wh_locations(id),
  note             text,
  created_by       uuid default auth.uid(),
  created_at       timestamptz not null default now()
);

create table if not exists public.wh_document_lines (
  id           bigint generated always as identity primary key,
  document_id  bigint not null references public.wh_documents(id) on delete cascade,
  item_id      bigint not null references public.wh_items(id),
  location_id  bigint references public.wh_locations(id),
  qty          numeric(14,3) not null check (qty > 0),
  qty_verified numeric(14,3) not null default 0 check (qty_verified >= 0),
  batch_no     text not null default '',
  serial_no    text not null default '',
  source_line_id bigint
);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'wh_transactions_document_fk') then
    alter table public.wh_transactions
      add constraint wh_transactions_document_fk foreign key (document_id)
      references public.wh_documents(id);
  end if;
end $$;

-- ---------- 3) Material requests ----------
create table if not exists public.wh_material_requests (
  id            bigint generated always as identity primary key,
  req_no        text not null unique,
  department    text not null,
  wo_id         bigint references public.work_orders(id),
  status        text not null default 'SUBMITTED'
                check (status in ('SUBMITTED', 'APPROVED', 'REJECTED', 'PARTIALLY_ISSUED', 'ISSUED', 'RECEIVED')),
  needed_date   date,
  notes         text,
  reject_reason text,
  requested_by  uuid default auth.uid(),
  reviewed_by   uuid,
  reviewed_at   timestamptz,
  created_at    timestamptz not null default now()
);

create table if not exists public.wh_material_request_lines (
  id             bigint generated always as identity primary key,
  request_id     bigint not null references public.wh_material_requests(id) on delete cascade,
  item_id        bigint not null references public.wh_items(id),
  qty_requested  numeric(14,3) not null check (qty_requested > 0),
  qty_issued     numeric(14,3) not null default 0 check (qty_issued >= 0),
  constraint wh_req_line_issue check (qty_issued <= qty_requested)
);

alter table public.wh_documents              enable row level security;
alter table public.wh_document_lines         enable row level security;
alter table public.wh_material_requests      enable row level security;
alter table public.wh_material_request_lines enable row level security;

-- Readers: warehouse-viewers see everything; a department sees its own requests
drop policy if exists wh_documents_read on public.wh_documents;
create policy wh_documents_read on public.wh_documents
  for select to authenticated using (public.wh_has_permission('view_inventory'));

drop policy if exists wh_document_lines_read on public.wh_document_lines;
create policy wh_document_lines_read on public.wh_document_lines
  for select to authenticated using (public.wh_has_permission('view_inventory'));

drop policy if exists wh_requests_read on public.wh_material_requests;
create policy wh_requests_read on public.wh_material_requests
  for select to authenticated
  using (public.wh_has_permission('view_inventory')
         or lower(department) = lower(coalesce(my_department(), '')));

drop policy if exists wh_request_lines_read on public.wh_material_request_lines;
create policy wh_request_lines_read on public.wh_material_request_lines
  for select to authenticated
  using (exists (select 1 from public.wh_material_requests r where r.id = request_id));

-- No direct writes from users: everything goes through the functions below
revoke insert, update, delete on public.wh_documents, public.wh_document_lines,
  public.wh_material_requests, public.wh_material_request_lines from anon, authenticated;

-- ---------- 4) Helpers ----------
create or replace function public.wh_new_no(p_prefix text)
returns text language sql set search_path to 'public'
as $$
  select p_prefix || '-' || to_char(now(), 'YYMMDD') || '-' || lpad(nextval('public.wh_doc_seq')::text, 5, '0');
$$;

create or replace function public.wh_require(p_permission text)
returns void language plpgsql security definer set search_path to 'public'
as $$
begin
  if not public.wh_has_permission(p_permission) then
    raise exception 'NOT_ALLOWED: %', p_permission;
  end if;
end;
$$;

create or replace function public.wh_check_line(p_item_id bigint, p_qty numeric, p_batch text, p_serial text)
returns void language plpgsql security definer set search_path to 'public'
as $$
declare
  v_item public.wh_items;
begin
  if p_qty is null or p_qty <= 0 then raise exception 'QTY_INVALID'; end if;
  select * into v_item from public.wh_items where id = p_item_id;
  if not found or v_item.status <> 'ACTIVE' then raise exception 'ITEM_INACTIVE'; end if;
  if v_item.track_batch and coalesce(p_batch, '') = '' then raise exception 'BATCH_REQUIRED: %', v_item.code; end if;
  if v_item.track_serial and (coalesce(p_serial, '') = '' or p_qty <> 1) then
    raise exception 'SERIAL_REQUIRED: %', v_item.code;
  end if;
end;
$$;

-- ---------- 5) Receiving (استلام) ----------
create or replace function public.post_receiving(p_location_id bigint, p_note text, p_lines jsonb)
returns bigint
language plpgsql security definer set search_path to 'public'
as $$
declare
  v_doc bigint;
  v_line jsonb;
  v_item bigint;
  v_qty numeric;
  v_batch text;
  v_serial text;
begin
  perform public.wh_require('receive');
  if p_lines is null or jsonb_array_length(p_lines) = 0 then raise exception 'NO_LINES'; end if;

  insert into public.wh_documents (doc_no, doc_type, to_location_id, note)
  values (public.wh_new_no('RCV'), 'RECEIVING', p_location_id, p_note)
  returning id into v_doc;

  for v_line in select * from jsonb_array_elements(p_lines) loop
    v_item   := (v_line->>'item_id')::bigint;
    v_qty    := (v_line->>'qty')::numeric;
    v_batch  := coalesce(v_line->>'batch', '');
    v_serial := coalesce(v_line->>'serial', '');
    perform public.wh_check_line(v_item, v_qty, v_batch, v_serial);

    insert into public.wh_document_lines (document_id, item_id, location_id, qty, batch_no, serial_no)
    values (v_doc, v_item, p_location_id, v_qty, v_batch, v_serial);

    perform public.post_wh_movement('RECEIVE', 'ON_HAND', v_item, p_location_id, v_batch, v_serial, v_qty, v_doc, p_note);
  end loop;

  return v_doc;
end;
$$;

-- ---------- 6) Material requests (طلب صرف) ----------
create or replace function public.create_material_request(
  p_department text, p_wo_id bigint, p_needed_date date, p_notes text, p_lines jsonb)
returns bigint
language plpgsql security definer set search_path to 'public'
as $$
declare
  v_req bigint;
  v_line jsonb;
begin
  perform public.wh_require('request_create');
  if coalesce(p_department, '') = '' then raise exception 'DEPARTMENT_REQUIRED'; end if;
  -- المدير يطلب لأي قسم، الباقي لقسمه بس
  if current_user_role() <> 'manager' and lower(p_department) <> lower(coalesce(my_department(), '')) then
    raise exception 'DEPT_MISMATCH';
  end if;
  if p_lines is null or jsonb_array_length(p_lines) = 0 then raise exception 'NO_LINES'; end if;

  insert into public.wh_material_requests (req_no, department, wo_id, needed_date, notes)
  values (public.wh_new_no('REQ'), p_department, p_wo_id, p_needed_date, p_notes)
  returning id into v_req;

  for v_line in select * from jsonb_array_elements(p_lines) loop
    if (v_line->>'qty')::numeric <= 0 then raise exception 'QTY_INVALID'; end if;
    insert into public.wh_material_request_lines (request_id, item_id, qty_requested)
    values (v_req, (v_line->>'item_id')::bigint, (v_line->>'qty')::numeric);
  end loop;

  return v_req;
end;
$$;

create or replace function public.review_material_request(p_request_id bigint, p_approve boolean, p_reason text)
returns void
language plpgsql security definer set search_path to 'public'
as $$
declare
  v_req public.wh_material_requests;
begin
  perform public.wh_require('request_review');
  select * into v_req from public.wh_material_requests where id = p_request_id for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if v_req.status <> 'SUBMITTED' then raise exception 'BAD_STATUS'; end if;
  if not p_approve and coalesce(p_reason, '') = '' then raise exception 'REASON_REQUIRED'; end if;

  update public.wh_material_requests
     set status = case when p_approve then 'APPROVED' else 'REJECTED' end,
         reject_reason = case when p_approve then null else p_reason end,
         reviewed_by = auth.uid(), reviewed_at = now()
   where id = p_request_id;
end;
$$;

-- ---------- 7) Issue (صرف) against an approved request ----------
create or replace function public.issue_material_request(p_request_id bigint, p_note text, p_lines jsonb)
returns bigint
language plpgsql security definer set search_path to 'public'
as $$
declare
  v_req public.wh_material_requests;
  v_doc bigint;
  v_line jsonb;
  v_rl public.wh_material_request_lines;
  v_qty numeric;
  v_loc bigint;
  v_batch text;
  v_serial text;
  v_open_count int;
begin
  perform public.wh_require('issue');
  select * into v_req from public.wh_material_requests where id = p_request_id for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if v_req.status not in ('APPROVED', 'PARTIALLY_ISSUED') then raise exception 'BAD_STATUS'; end if;
  if p_lines is null or jsonb_array_length(p_lines) = 0 then raise exception 'NO_LINES'; end if;

  insert into public.wh_documents (doc_no, doc_type, department, request_id, note)
  values (public.wh_new_no('ISS'), 'ISSUE', v_req.department, p_request_id, p_note)
  returning id into v_doc;

  for v_line in select * from jsonb_array_elements(p_lines) loop
    select * into v_rl from public.wh_material_request_lines
     where id = (v_line->>'line_id')::bigint and request_id = p_request_id for update;
    if not found then raise exception 'LINE_NOT_IN_REQUEST'; end if;

    v_qty    := (v_line->>'qty')::numeric;
    v_loc    := (v_line->>'location_id')::bigint;
    v_batch  := coalesce(v_line->>'batch', '');
    v_serial := coalesce(v_line->>'serial', '');
    if v_qty <= 0 or v_qty > v_rl.qty_requested - v_rl.qty_issued then raise exception 'QTY_EXCEEDS_OPEN'; end if;
    perform public.wh_check_line(v_rl.item_id, v_qty, v_batch, v_serial);

    insert into public.wh_document_lines (document_id, item_id, location_id, qty, batch_no, serial_no, source_line_id)
    values (v_doc, v_rl.item_id, v_loc, v_qty, v_batch, v_serial, v_rl.id);

    -- الرصيد بيتقفل هنا: المحرك بيرفض لو المتاح مش كفاية
    perform public.post_wh_movement('ISSUE', 'ON_HAND', v_rl.item_id, v_loc, v_batch, v_serial, -v_qty, v_doc, p_note);

    update public.wh_material_request_lines set qty_issued = qty_issued + v_qty where id = v_rl.id;
  end loop;

  select count(*) into v_open_count from public.wh_material_request_lines
   where request_id = p_request_id and qty_issued < qty_requested;
  update public.wh_material_requests
     set status = case when v_open_count = 0 then 'ISSUED' else 'PARTIALLY_ISSUED' end
   where id = p_request_id;

  return v_doc;
end;
$$;

-- القسم بيأكد الاستلام
create or replace function public.confirm_request_received(p_request_id bigint)
returns void
language plpgsql security definer set search_path to 'public'
as $$
declare
  v_req public.wh_material_requests;
begin
  perform public.wh_require('request_create');
  select * into v_req from public.wh_material_requests where id = p_request_id for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if current_user_role() <> 'manager' and lower(v_req.department) <> lower(coalesce(my_department(), '')) then
    raise exception 'DEPT_MISMATCH';
  end if;
  if v_req.status not in ('ISSUED', 'PARTIALLY_ISSUED') then raise exception 'BAD_STATUS'; end if;
  update public.wh_material_requests set status = 'RECEIVED' where id = p_request_id;
end;
$$;

-- ---------- 8) Transfer (تحويل) ----------
create or replace function public.post_transfer(
  p_item_id bigint, p_from bigint, p_to bigint, p_qty numeric,
  p_batch text, p_serial text, p_note text)
returns bigint
language plpgsql security definer set search_path to 'public'
as $$
declare
  v_doc bigint;
  v_batch text := coalesce(p_batch, '');
  v_serial text := coalesce(p_serial, '');
begin
  perform public.wh_require('transfer');
  if p_from = p_to then raise exception 'SAME_LOCATION'; end if;
  perform public.wh_check_line(p_item_id, p_qty, v_batch, v_serial);

  insert into public.wh_documents (doc_no, doc_type, from_location_id, to_location_id, note)
  values (public.wh_new_no('TRF'), 'TRANSFER', p_from, p_to, p_note)
  returning id into v_doc;

  insert into public.wh_document_lines (document_id, item_id, location_id, qty, batch_no, serial_no)
  values (v_doc, p_item_id, p_from, p_qty, v_batch, v_serial);

  perform public.post_wh_movement('TRANSFER_OUT', 'ON_HAND', p_item_id, p_from, v_batch, v_serial, -p_qty, v_doc, p_note);
  perform public.post_wh_movement('TRANSFER_IN',  'ON_HAND', p_item_id, p_to,   v_batch, v_serial,  p_qty, v_doc, p_note);
  return v_doc;
end;
$$;

-- ---------- 9) Returns (مرتجع) → quarantine → verify ----------
create or replace function public.create_internal_return(p_department text, p_note text, p_lines jsonb)
returns bigint
language plpgsql security definer set search_path to 'public'
as $$
declare
  v_doc bigint;
  v_quar bigint;
  v_line jsonb;
  v_item bigint;
  v_qty numeric;
  v_batch text;
  v_serial text;
begin
  perform public.wh_require('return_create');
  if current_user_role() <> 'manager' and lower(coalesce(p_department, '')) <> lower(coalesce(my_department(), '')) then
    raise exception 'DEPT_MISMATCH';
  end if;
  select id into v_quar from public.wh_locations where level = 'QUARANTINE' and status = 'ACTIVE' limit 1;
  if v_quar is null then raise exception 'NO_QUARANTINE_LOCATION'; end if;
  if p_lines is null or jsonb_array_length(p_lines) = 0 then raise exception 'NO_LINES'; end if;

  insert into public.wh_documents (doc_no, doc_type, department, to_location_id, note)
  values (public.wh_new_no('RTN'), 'RETURN', p_department, v_quar, p_note)
  returning id into v_doc;

  for v_line in select * from jsonb_array_elements(p_lines) loop
    v_item   := (v_line->>'item_id')::bigint;
    v_qty    := (v_line->>'qty')::numeric;
    v_batch  := coalesce(v_line->>'batch', '');
    v_serial := coalesce(v_line->>'serial', '');
    perform public.wh_check_line(v_item, v_qty, v_batch, v_serial);

    insert into public.wh_document_lines (document_id, item_id, location_id, qty, batch_no, serial_no)
    values (v_doc, v_item, v_quar, v_qty, v_batch, v_serial);

    perform public.post_wh_movement('RETURN_IN', 'ON_HAND', v_item, v_quar, v_batch, v_serial, v_qty, v_doc, p_note);
  end loop;
  return v_doc;
end;
$$;

-- التحقق: الكمية المقبولة بتتنقل من الحجر لمكان التخزين، والباقي بيفضل في الحجر
create or replace function public.verify_internal_return(p_document_id bigint, p_to_location bigint, p_lines jsonb)
returns void
language plpgsql security definer set search_path to 'public'
as $$
declare
  v_doc public.wh_documents;
  v_line jsonb;
  v_dl public.wh_document_lines;
  v_ok numeric;
begin
  perform public.wh_require('return_verify');
  select * into v_doc from public.wh_documents where id = p_document_id for update;
  if not found or v_doc.doc_type <> 'RETURN' then raise exception 'NOT_A_RETURN'; end if;
  if p_lines is null or jsonb_array_length(p_lines) = 0 then raise exception 'NO_LINES'; end if;
  if p_to_location = v_doc.to_location_id then raise exception 'SAME_LOCATION'; end if;

  for v_line in select * from jsonb_array_elements(p_lines) loop
    select * into v_dl from public.wh_document_lines
     where id = (v_line->>'line_id')::bigint and document_id = p_document_id for update;
    if not found then raise exception 'LINE_NOT_IN_DOCUMENT'; end if;

    v_ok := (v_line->>'qty_ok')::numeric;
    if v_ok <= 0 then continue; end if;
    if v_ok > v_dl.qty - v_dl.qty_verified then raise exception 'QTY_EXCEEDS_UNVERIFIED'; end if;

    perform public.post_wh_movement('TRANSFER_OUT', 'ON_HAND', v_dl.item_id, v_doc.to_location_id,
      v_dl.batch_no, v_dl.serial_no, -v_ok, p_document_id, 'تحقق مرتجع');
    perform public.post_wh_movement('TRANSFER_IN', 'ON_HAND', v_dl.item_id, p_to_location,
      v_dl.batch_no, v_dl.serial_no, v_ok, p_document_id, 'تحقق مرتجع');

    update public.wh_document_lines set qty_verified = qty_verified + v_ok where id = v_dl.id;
  end loop;
end;
$$;

-- ---------- 9b) Item list for users who raise requests / returns (names only, no balances) ----------
drop policy if exists wh_items_read on public.wh_items;
create policy wh_items_read on public.wh_items
  for select to authenticated
  using (public.wh_has_permission('view_inventory')
         or public.wh_has_permission('request_create')
         or public.wh_has_permission('return_create'));

-- ---------- 10) Grants for the app (functions check permissions themselves) ----------
grant execute on function
  public.post_receiving(bigint, text, jsonb),
  public.create_material_request(text, bigint, date, text, jsonb),
  public.review_material_request(bigint, boolean, text),
  public.issue_material_request(bigint, text, jsonb),
  public.confirm_request_received(bigint),
  public.post_transfer(bigint, bigint, bigint, numeric, text, text, text),
  public.create_internal_return(text, text, jsonb),
  public.verify_internal_return(bigint, bigint, jsonb)
to authenticated;
