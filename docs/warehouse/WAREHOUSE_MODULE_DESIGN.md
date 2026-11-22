# Warehouse / Internal Distribution Center Module — Design

Status: **draft for review. Nothing here is applied to the database or deployed.**
Schema draft: [`schema_draft.sql`](./schema_draft.sql) (not in `supabase/migrations`, so it will not run by accident).

---

## 0. Scope and assumptions

- One factory, one warehouse, many storage locations. Internal consumers only (no customers, no sales, no external shipping).
- Inbound from **Purchasing** (`purchase_items`) and **Production** (finished goods, `wo_production_log`), plus **internal returns** from departments.
- Outbound to departments and projects. The module is added to the existing app (`app/`, `lib/`, `components/`, `supabase/`). It is not a separate app.

Assumptions to confirm (see section 17):
1. **Projects:** the app has no `projects` table. This design uses `work_orders` as the project reference (`wo_id`).
2. **Item master:** there is no stock item master yet. The `tools` table is for tools and custody, not stock. This design adds `wh_items` as the shared master that Purchasing can reuse later.
3. **Departments:** `app_users.department` is a text code (e.g. `MECH_ASSEMBLY`, `كهربا`, `sheet`). The warehouse uses the same code, so no new table is needed.
4. **Approvals:** configurable per document type, with a quantity threshold (section 9).

---

## 1. Placement in the existing project

```
app/
  warehouse/                       dashboard + all warehouse pages (server components, same shell as other modules)
    page.tsx                       dashboard
    locations/page.tsx
    items/page.tsx                 shared item master
    inventory/page.tsx             balances by item / location
    receiving/page.tsx
    requests/page.tsx              list
    requests/[id]/page.tsx         request review + issue
    issues/page.tsx
    transfers/page.tsx
    returns/page.tsx               verification queue
    adjustments/page.tsx
    counts/page.tsx
    reports/[report]/page.tsx      one route, many reports
    settings/page.tsx              approval rules, role permissions
  api/warehouse/                   route handlers (thin: validate + call RPC)
lib/warehouse/
  permissions.ts                   permission keys + checks
  validation.ts                    zod-style validators (shared client/server)
  types.ts
  queries.ts                       read helpers
components/warehouse/              WhTable, WhFilters, LocationPicker, LineItemsEditor, StockBadge, ...
supabase/                          migrations go here when approved (040+)
```

Navigation: add one group `warehouse` to `lib/nav.ts`, with `secretaryVisible: false`. The rest of the nav stays unchanged.

---

## 2. Database schema

Full DDL: [`schema_draft.sql`](./schema_draft.sql). Summary:

| Table | Purpose |
|---|---|
| `wh_locations` | Area → Rack → Shelf → Bin tree (`parent_id`), plus a `QUARANTINE` location for returns awaiting verification |
| `wh_items` | Shared item master (code, name, unit, minimum quantity, batch/serial flags) |
| `wh_inventory` | Current balance per item + location + batch + serial. `qty_on_hand`, `qty_reserved`, generated `qty_available` |
| `wh_transactions` | **Append-only ledger.** Every change to any quantity is one row, with before/after values |
| `wh_documents` + `wh_document_lines` | Receiving, issue, transfer, return, adjustment and count documents (header + lines) |
| `wh_material_requests` + `wh_material_request_lines` | Department material requests and their issue progress |
| `wh_stock_counts` + `wh_stock_count_lines` | Full and cycle counts, with generated `diff = physical − system` |
| `wh_adjustment_reasons` | Damage, loss, found, manual correction, and their approval flags |
| `wh_approval_settings` | Approval on/off and threshold per document type |
| `wh_role_permissions` | Permission keys per role (editable by the manager) |

### Relationships

```
wh_locations (parent_id) ─┐
wh_items ──┬──────────────┼──► wh_inventory (item, location, batch, serial)
           │              │         ▲
           │              │         │ only written by post_wh_movement()
           │              │
           │         wh_transactions (ledger) ──► wh_documents (document_id)
           │
           ├──► wh_document_lines ──► wh_documents ──► wh_material_requests (request_id)
           ├──► wh_material_request_lines ──► wh_material_requests
           └──► wh_stock_count_lines ──► wh_stock_counts
app_users.department (code) ◄── wh_documents.department, wh_material_requests.department
purchase_items.id / wo_production_log.id ◄── wh_documents.source_ref (integration)
```

---

## 3. Business rules

1. **No quantity changes outside the transaction engine.** `wh_inventory` has no write policy for users. Only `post_wh_movement()` (security definer) writes to it, and it always writes a `wh_transactions` row in the same database transaction.
2. **Ledger is append-only.** `UPDATE` and `DELETE` on `wh_transactions` raise an exception (trigger). Corrections are new transactions.
3. **No negative stock.** `qty_on_hand ≥ 0`, and `qty_reserved ≤ qty_on_hand` (checks). A move that would break this is rejected with the available quantity in the message.
4. **Reserved vs. on-hand.** Approved requests reserve stock (`affects = RESERVED`). Issue converts reserved into issued (`ON_HAND` decreases, `RESERVED` decreases). Cancelling a request releases the reservation.
5. **Batch and serial.** If an item has `track_batch` or `track_serial`, the line must include them. Serials are unique per item (quantity 1 per serial).
6. **Receiving.** A receiving document must reference its source (purchase item, production log, or return). Quantity received cannot exceed the open quantity on the source.
7. **Inspection (optional).** If inspection is enabled for an item category, received goods go to `QUARANTINE` first. They become available only after a `TRANSFER` out of quarantine.
8. **Returns.** Internal returns always land in `QUARANTINE`. They become available only after verification (transfer to a storage location). Verification records the verified quantity and any difference.
9. **Issue.** Issue requires an approved request (or a direct issue by a manager with a reason). It records issued-by, received-by (signature in the UI: name + ID), date, quantity and location.
10. **Transfers.** Between two active storage locations. Same item, same batch/serial. A transfer is two ledger rows (`TRANSFER_OUT`, `TRANSFER_IN`) with the same document.
11. **Adjustments.** Require a reason code, a user and a date. Depending on settings they need approval. An adjustment is posted only once approved.
12. **Stock count.** A count is taken per location (cycle) or across the warehouse (full). Discrepancies are shown per line. On approval, the engine posts one `COUNT_ADJUST` transaction per non-zero line. Nothing is adjusted before approval.
13. **Minimum level.** `wh_items.min_qty`. When total available for an item drops below it, a notification is sent (section 13).
14. **Locations.** A location can be deactivated only when it is empty. Child locations must have the same or a deeper level. `AREA` has no parent.

---

## 4. Inventory transaction engine

Single entry point (PL/pgSQL, security definer, `search_path = public`):

```
post_wh_movement(
  p_txn_type   text,      -- RECEIVE | ISSUE | TRANSFER_OUT | TRANSFER_IN | RETURN_IN | ADJUST | COUNT_ADJUST | RESERVE | RELEASE
  p_item_id    bigint,
  p_location_id bigint,
  p_batch_no   text,      -- '' if none
  p_serial_no  text,      -- '' if none
  p_delta      numeric,   -- signed, non-zero
  p_affects    text,      -- ON_HAND | RESERVED
  p_document_id bigint,
  p_reason     text
) returns bigint           -- transaction id
```

Steps inside one transaction:
1. Lock the inventory row (`SELECT … FOR UPDATE`), or create it with zero balance.
2. Compute `before`, `after`. Reject if `after < 0`, or if reserved would exceed on-hand.
3. Update `wh_inventory`.
4. Insert `wh_transactions` with `qty_before`, `qty_after`, `created_by = auth.uid()`, and the document link.
5. If the item is now below `min_qty`, insert a row in the notification queue.

Document functions wrap several movements in one call, so a document posts all or nothing:
`post_receiving(doc_id)`, `post_issue(doc_id)`, `post_transfer(doc_id)`, `post_return_verify(doc_id)`, `post_adjustment(doc_id)`, `post_count(count_id)`.

Permission checks happen inside these functions, so a bypassed UI still cannot post.

---

## 5. Workflows

- **Receiving:** Source (purchasing / production / return) → Receiving document (DRAFT) → Inspection (optional, to quarantine) → Put away to a storage location → `post_receiving` → balances updated → notification "receiving completed".
- **Material request:** Department creates request (SUBMITTED) → warehouse review (APPROVED / REJECTED with reason) → reservation on approval → issue (`post_issue`, partial issue allowed) → department confirms receipt (RECEIVED) → status ISSUED / RECEIVED.
- **Transfer:** choose from/to location, item, qty → `post_transfer` → balances updated.
- **Return:** department submits return (QUARANTINE) → warehouse verifies quantity and condition → transfer to storage (`post_return_verify`) → available.
- **Adjustment:** reason code + qty + location → if threshold exceeded or setting enabled, PENDING_APPROVAL → approver posts → ledger.
- **Stock count:** create count (full or cycle, optional location scope) → count sheets filled → submit → discrepancies shown → approve → `post_count` generates adjustments.

---

## 6. Backend APIs

Read-only lists use the Supabase client from server components (RLS applies). Every write goes through a route handler that calls a Postgres function. Route handlers stay thin: auth check, validation, RPC, notification.

| Method | Route | Calls |
|---|---|---|
| GET/POST | `/api/warehouse/locations` | insert / update via `wh_save_location()` |
| GET/POST | `/api/warehouse/items` | `wh_save_item()` |
| POST | `/api/warehouse/receiving` | create draft; `post_receiving` |
| POST | `/api/warehouse/requests` | create request (SUBMITTED) |
| POST | `/api/warehouse/requests/[id]/review` | approve / reject; reserve |
| POST | `/api/warehouse/requests/[id]/issue` | `post_issue` (partial allowed) |
| POST | `/api/warehouse/requests/[id]/confirm` | department confirms receipt |
| POST | `/api/warehouse/transfers` | `post_transfer` |
| POST | `/api/warehouse/returns` | create return (QUARANTINE) |
| POST | `/api/warehouse/returns/[id]/verify` | `post_return_verify` |
| POST | `/api/warehouse/adjustments` | create; `post_adjustment` on approval |
| POST | `/api/warehouse/counts` | create / submit / approve (`post_count`) |
| GET | `/api/warehouse/reports/[report]?…` | read views; CSV export |

Every write returns `{ ok, id, doc_no }` or `{ error, code }` with stable codes (`INSUFFICIENT_STOCK`, `LOCATION_INACTIVE`, `NOT_ALLOWED`, `APPROVAL_REQUIRED`, …) so the UI can show the right Arabic message.

---

## 7. Frontend pages and components

Pages (all RTL, same `Page`, `PageHeader`, `PageBody`, `Modal`, `Field`, `Badge`, `EmptyState`, `Tooltip` components the purchases module uses):

- **Dashboard** (`/warehouse`): widgets in section 10.
- **Locations** (`/warehouse/locations`): tree view (Area › Rack › Shelf › Bin), add child, status toggle, capacity bar.
- **Items** (`/warehouse/items`): master list, min level, batch/serial flags.
- **Inventory** (`/warehouse/inventory`): table per item and per location. Expand to see batches/serials.
- **Receiving / Issues / Transfers / Returns / Adjustments / Counts:** list + "new" modal, using `LineItemsEditor` (item picker, location picker, qty, batch, serial).
- **Requests** (`/warehouse/requests`): list with status tabs; detail page shows lines with requested / reserved / issued.
- **Reports** (`/warehouse/reports/[report]`): one table component, filters per report, CSV export.
- **Settings:** approval rules, quarantine location, role-permission matrix.

Shared components (`components/warehouse/`): `WhTable` (sort, pagination, empty state), `WhFilters` (date range, location, item, status, department), `LocationPicker` (tree select), `ItemPicker` (search by code/name), `LineItemsEditor`, `StockBadge` (on hand / reserved / available), `StatusBadge`, `DocumentHeader`.

---

## 8. Forms and validation

| Field | Rule |
|---|---|
| Item code | required, unique, upper-case, no spaces |
| Item unit | required, from list |
| Location code | required, unique, `[A-Z0-9-]{2,20}` |
| Location parent | required unless AREA; parent level must be one step above |
| Quantity | required, > 0, max 3 decimals; integer if unit is "عدد" |
| Batch | required if item tracks batch |
| Serial | required if item tracks serial; quantity must be 1; unique per item |
| Request line | qty requested > 0; needed date ≥ today |
| Issue line | qty issued ≤ qty requested − already issued; ≤ available at location |
| Transfer | from ≠ to; both active; qty ≤ available at source |
| Adjustment | reason code required; if damage/loss, qty negative; if found, positive |
| Count line | physical qty ≥ 0 (blank = not counted yet) |

Validation runs on both sides: the same functions in `lib/warehouse/validation.ts` for the form, and in the Postgres functions (the database is the final check).

---

## 9. Approval (configurable)

`wh_approval_settings(key, enabled, threshold_qty, approver_roles)`

| Key | Default |
|---|---|
| `adjustment` | enabled, any quantity |
| `count_approval` | enabled |
| `request_approval` | enabled for requests with a line above `threshold_qty` (default 100 units) |
| `return_verification` | always required (not configurable) |
| `receiving_inspection` | off (per item category) |

Approver roles default to `manager`. Approval records `approved_by` and `approved_at` on the document.

---

## 10. Dashboard widgets

| Widget | Source |
|---|---|
| Inventory summary (items, locations, total value if costs are added later) | `wh_inventory` aggregates |
| Low stock items | `wh_items` where available < `min_qty` |
| Recent receiving | last 10 `RECEIVE` transactions |
| Recent issues | last 10 `ISSUE` transactions |
| Stock movement statistics (in / out per day, last 30 days) | `wh_transactions` |
| Inventory by location (bar) | `wh_inventory` grouped by area |
| Pending requests | `wh_material_requests` in SUBMITTED / APPROVED-not-issued |
| Pending approvals (adjustments, counts, requests) | documents in PENDING_APPROVAL |
| Returns awaiting verification | `wh_documents` RETURN in DRAFT |
| KPIs | fill rate (issued ÷ requested), average issue lead time, count accuracy (1 − abs(diff)/system), adjustment rate |

---

## 11. Reports

Inventory balance · Item ledger (per item, all transactions with running balance) · Receiving history · Issue history · Internal transfers · Returns · Stock adjustments · Inventory by location · Low stock · Dead stock (no movement in N days, configurable) · Fast moving (top N by issued quantity) · Slow moving (bottom N with stock).

All reports read from views (`v_wh_*`) built on the ledger and inventory tables, with date, location, item and department filters, and CSV export.

---

## 12. Permissions matrix

Keys live in `wh_role_permissions(role, permission)`. Roles are the existing `app_users.role` values (`admin`, `manager`, `secretary`), and departments are checked where a permission is scoped to a department.

| Permission | manager | admin | secretary | warehouse keeper (new role) | department user |
|---|---|---|---|---|---|
| View inventory | ✔ | ✔ | — | ✔ | own dept requests only |
| Manage locations / items | ✔ | — | — | ✔ | — |
| Receive materials | ✔ | ✔ | — | ✔ | — |
| Create material request | ✔ | ✔ | ✔ | — | ✔ (own dept) |
| Approve / reject requests | ✔ | — | — | ✔ | — |
| Issue materials | ✔ | — | — | ✔ | — |
| Confirm receipt of issue | — | — | — | — | ✔ (own dept) |
| Transfer inventory | ✔ | — | — | ✔ | — |
| Create return | ✔ | ✔ | ✔ | — | ✔ (own dept) |
| Verify return | ✔ | — | — | ✔ | — |
| Stock adjustment (create) | ✔ | — | — | ✔ | — |
| Approve adjustment | ✔ | — | — | — | — |
| Stock count (perform) | ✔ | — | — | ✔ | — |
| Approve count | ✔ | — | — | — | — |
| View reports | ✔ | ✔ | — | ✔ | — |
| Edit approval settings | ✔ | — | — | — | — |

Notes:
- The new role `warehouse` needs a `role` value added to the app's role list (`types/index.ts`, `lib/roles.ts`). Nothing else in the app changes.
- Secretary and admin stay as they are in the rest of the app.
- Enforced in two places: the functions (final check) and the UI (hide what the user cannot do).

---

## 13. Notifications

Reuse `lib/notify.ts` (push + email) and the existing `push_subscriptions`.

| Event | Who |
|---|---|
| Stock reaches minimum level | warehouse keeper + manager |
| Material request created | warehouse keeper + manager |
| Request approved / rejected | requester's department users |
| Receiving completed | warehouse keeper + purchasing / production user who created the source |
| Issue completed | requester's department users |
| Cycle count assigned | assigned counter |
| Adjustment / count waiting approval | approver roles |

Notification queue: a row per event (`wh_notifications`), sent by the existing cron route. This avoids blocking the transaction on email.

---

## 14. Audit log

- `wh_transactions` is the inventory audit: user, action (txn_type), date, before, after, document, reason. It is append-only.
- Document-level changes (status, approvals, cancellation) go to the existing `activity_log` (already used across the app), with the same fields.
- Nothing is deleted. Cancelled documents keep their status history.

---

## 15. Navigation menu

Group **المخزن** (warehouse), shown to users with `view inventory` or the department request permission:

- لوحة المخزن · المواقع · الأصناف · الأرصدة
- الاستلام · طلبات الصرف · الصرف · التحويلات · المرتجعات · التسويات · الجرد
- التقارير · الإعدادات

---

## 16. Integration points (later)

| Module | Integration |
|---|---|
| Purchasing (`purchase_items`) | Receiving source. `wh_items` can replace the free-text item name in purchases later |
| Production (`wo_production_log`, finished goods) | Receiving source for finished goods. Issue of materials to a work order |
| Work orders (`work_orders`) | Project reference on requests and issues (`wo_id`) |
| Mechanical / electrical assembly, maintenance, quality | Departments in material requests (department codes) |
| Attendance / HR | Users and departments (shared `app_users`) |
| Notifications, activity log | Shared (`lib/notify.ts`, `activity_log`) |

---

## 17. Phased plan and open questions

Phases (each one ships on its own):
1. **Foundation:** schema, RLS, transaction engine, locations, items, inventory view, dashboard with balances.
2. **Flows:** receiving, material requests + approval + issue, transfers, returns with quarantine.
3. **Control:** adjustments, stock counts, approval settings, notifications.
4. **Reports and KPIs:** all reports, dead / fast / slow moving, dashboard KPIs.
5. **Integration:** link purchasing and production sources, project references.

Decisions (answered by the owner, before coding):
1. **Warehouse keeper is a new role** (`warehouse`), added to the app's role list. Permissions follow the matrix in section 12.
2. **Item master will be imported later.** Phase 1 creates the item table empty, with a manual entry screen and an import step added when the list is ready.
3. **No receiving inspection for now.** Items go straight to storage. The inspection flag stays in the schema, set to off for all items.
4. **Every material request needs manager approval** (option a). The approval happens inside this module, using the existing manager accounts. No external system is needed.
5. **No unit cost for now.** Inventory value is not shown. It can be added later.
6. **Work orders (أوامر الشغل) are the project reference for every material request** (option a). Each request picks a work order number from the existing list.
7. **Standalone for now.** The warehouse works as its own module. It does not read from or write to Purchasing or Production until the owner says so. Section 16 (integration) is deferred. Work orders are only used as a reference, as in item 6.
