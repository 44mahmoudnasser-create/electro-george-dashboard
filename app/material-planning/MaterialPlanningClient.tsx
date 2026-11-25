"use client";
import { Fragment, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import { itemName, itemSearchText } from "@/lib/warehouse/labels";
import { whError } from "@/lib/warehouse/errors";
import type { RequisitionLine } from "@/lib/internal-requisition";
import { Page, PageHeader, PageBody } from "@/components/ui/Page";
import { Tabs } from "@/components/ui/Tabs";
import Badge from "@/components/ui/Badge";
import EmptyState from "@/components/ui/EmptyState";
import Modal from "@/components/ui/Modal";
import Field, { FormError } from "@/components/ui/Field";
import Spinner from "@/components/ui/Spinner";
import { useToast } from "@/components/ui/Toast";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import {
  Truck, ClipboardList, ListTree, Boxes, Warehouse, Lock, LockOpen, Search, ChevronDown, FileSpreadsheet,
} from "lucide-react";

/* ─────────── الأنواع ─────────── */
type Order = { id: number; wo_number: string; client_name: string | null; project_name: string | null; description: string | null };
type WoItem = {
  id: number; wo_id: number; item_no: number; description: string; part_no: string | null; qty: number;
  status: string | null; job_status: string | null; expected_delivery: string | null; plan_month: string | null;
};
type BomLine = {
  id: number; work_order_id: number; work_order_item_id: number | null; s_no: number | null; qty: number; unit: string | null;
  description: string; part_no: string | null; remark: string | null; department: string | null; qty_dispensed: number;
};
type TotalBomLine = { id: number; wo_id: number; s_no: number | null; qty: number; unit: string | null; description: string; part_no: string | null; remark: string | null };
type WhItem = { id: number; code: string; name: string; name_en: string | null; part_no: string | null; unit: string; min_qty: number; status: string; category: string | null };
type Balance = {
  id: number; item_id: number; location_id: number; batch_no: string; serial_no: string;
  qty_on_hand: number; qty_reserved: number; qty_available: number;
  location: { code: string; name: string; level: string } | null;
};
type Hold = {
  id: number; inventory_id: number; item_id: number; location_id: number; batch_no: string; serial_no: string;
  qty: number; work_order_item_id: number | null; note: string | null; status: string; created_at: string; released_at: string | null;
};
type Tab = "orders" | "bom" | "items" | "balances" | "holds";

const ITEM_STATUS: Record<string, string> = { draft: "مسودة", sent: "مرسل للاعتماد", approved: "معتمد" };
const norm = (s?: string | null) => (s ?? "").trim().toLowerCase();
const fmt = (n: number) => Number(n.toFixed(3)).toString();

export default function MaterialPlanningClient({ orders, items, bom, totalBom, whItems, balances, holds, holdsError, canHold, plannerName }: {
  orders: Order[]; items: WoItem[]; bom: BomLine[]; totalBom: TotalBomLine[];
  whItems: WhItem[]; balances: Balance[]; holds: Hold[]; holdsError?: string | null; canHold: boolean; plannerName: string | null;
}) {
  const router = useRouter();
  const toast = useToast();
  const confirm = useConfirm();
  const [tab, setTab] = useState<Tab>("orders");
  const [q, setQ] = useState("");
  const [bomWo, setBomWo] = useState<number | null>(orders[0]?.id ?? null);
  const [openWo, setOpenWo] = useState<number | null>(null);
  const [onlyAvailable, setOnlyAvailable] = useState(false);
  const [showReleased, setShowReleased] = useState(false);
  const [holdFor, setHoldFor] = useState<{ itemId: number; woItemId: number | null; balanceId?: number } | null>(null);

  /* ─────────── فهارس ─────────── */
  const orderById = useMemo(() => new Map(orders.map(o => [o.id, o])), [orders]);
  const woItemById = useMemo(() => new Map(items.map(i => [i.id, i])), [items]);
  const whItemById = useMemo(() => new Map(whItems.map(i => [i.id, i])), [whItems]);
  const itemsByWo = useMemo(() => {
    const m = new Map<number, WoItem[]>();
    items.forEach(i => m.set(i.wo_id, [...(m.get(i.wo_id) ?? []), i]));
    m.forEach(list => list.sort((a, b) => a.item_no - b.item_no));
    return m;
  }, [items]);
  const activeHolds = useMemo(() => holds.filter(h => h.status === "ACTIVE"), [holds]);
  const heldByWoItem = useMemo(() => {
    const m = new Map<number, number>();
    activeHolds.forEach(h => { if (h.work_order_item_id) m.set(h.work_order_item_id, (m.get(h.work_order_item_id) ?? 0) + h.qty); });
    return m;
  }, [activeHolds]);
  // إجمالي كل صنف في كل المواقع
  const totalsByItem = useMemo(() => {
    const m = new Map<number, { onHand: number; reserved: number; available: number }>();
    balances.forEach(b => {
      const t = m.get(b.item_id) ?? { onHand: 0, reserved: 0, available: 0 };
      t.onHand += b.qty_on_hand; t.reserved += b.qty_reserved; t.available += b.qty_available;
      m.set(b.item_id, t);
    });
    return m;
  }, [balances]);
  // مطابقة سطر BOM بصنف المخزن برقم القطعة
  const whItemByPart = useMemo(() => {
    const m = new Map<string, WhItem>();
    whItems.forEach(i => { if (i.part_no) m.set(norm(i.part_no), i); });
    return m;
  }, [whItems]);

  const woLabel = (o?: Order | null) => o ? [o.wo_number, o.client_name, o.project_name].filter(Boolean).join(" — ") : "—";
  const woItemLabel = (id: number | null) => {
    const it = id ? woItemById.get(id) : undefined;
    if (!it) return "—";
    return `${orderById.get(it.wo_id)?.wo_number ?? "—"} / بند ${it.item_no}`;
  };

  /* ─────────── فلترة كل تبويب ─────────── */
  const s = norm(q);
  const filteredOrders = useMemo(() => orders.filter(o => {
    if (!s) return true;
    if ([o.wo_number, o.client_name, o.project_name, o.description].some(v => norm(v).includes(s))) return true;
    return (itemsByWo.get(o.id) ?? []).some(i => norm(i.description).includes(s) || norm(i.part_no).includes(s));
  }), [orders, itemsByWo, s]);

  const filteredWhItems = useMemo(() => whItems.filter(i => {
    if (onlyAvailable && !((totalsByItem.get(i.id)?.available ?? 0) > 0)) return false;
    if (!s) return true;
    return norm(i.code).includes(s) || norm(i.part_no).includes(s) || itemSearchText(i).includes(s) || norm(i.category).includes(s);
  }), [whItems, totalsByItem, onlyAvailable, s]);

  const filteredBalances = useMemo(() => balances.filter(b => {
    if (onlyAvailable && b.qty_available <= 0) return false;
    if (!onlyAvailable && b.qty_on_hand === 0 && b.qty_reserved === 0) return false;
    if (!s) return true;
    const it = whItemById.get(b.item_id);
    return norm(it?.code).includes(s) || norm(it?.part_no).includes(s) || itemSearchText(it).includes(s)
      || norm(b.location?.code).includes(s) || norm(b.batch_no).includes(s);
  }), [balances, whItemById, onlyAvailable, s]);

  const filteredHolds = useMemo(() => (showReleased ? holds : activeHolds).filter(h => {
    if (!s) return true;
    const it = whItemById.get(h.item_id);
    return norm(it?.code).includes(s) || itemSearchText(it).includes(s) || norm(woItemLabel(h.work_order_item_id)).includes(s) || norm(h.note).includes(s);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [holds, activeHolds, showReleased, whItemById, s]);

  const release = async (h: Hold) => {
    const it = whItemById.get(h.item_id);
    const ok = await confirm({
      title: "فك هذا الحجز؟",
      message: <>ستعود الكمية <span className="tabular-nums">{fmt(h.qty)}</span> من {itemName(it)} إلى الرصيد المتاح.</>,
      confirmText: "فك الحجز",
      tone: "primary",
    });
    if (!ok) return;
    const { error } = await supabase.rpc("wh_release_hold", { p_hold_id: h.id });
    if (error) { toast.error(whError(error.message)); return; }
    toast.success("تم فك الحجز");
    router.refresh();
  };

  const tabs = [
    { value: "orders" as const, label: "أوامر العمل", count: orders.length, icon: <ClipboardList className="size-3.5" /> },
    { value: "bom" as const, label: "قوائم المواد", icon: <ListTree className="size-3.5" /> },
    { value: "items" as const, label: "أصناف المخزن", count: whItems.length, icon: <Boxes className="size-3.5" /> },
    { value: "balances" as const, label: "أرصدة المخزن", icon: <Warehouse className="size-3.5" /> },
    { value: "holds" as const, label: "الحجوزات", count: activeHolds.length, icon: <Lock className="size-3.5" /> },
  ];

  const searchPlaceholder: Record<Tab, string> = {
    orders: "بحث برقم الأمر أو العميل أو المشروع أو البند",
    bom: "بحث في وصف المادة أو رقم القطعة",
    items: "بحث بالكود أو الاسم أو رقم القطعة",
    balances: "بحث بالصنف أو الموقع أو الدفعة",
    holds: "بحث بالصنف أو أمر العمل أو الملاحظة",
  };

  /* ═══════════════════════ العرض ═══════════════════════ */
  return (
    <Page width="6xl">
      <PageHeader
        title="تخطيط المواد"
        icon={Truck}
        subtitle="أوامر العمل وقوائم المواد وأرصدة مركز التوزيع، وحجز الرصيد للبنود"
        tabs={<Tabs value={tab} onChange={setTab} items={tabs} ariaLabel="أقسام الصفحة" />}
      >
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full max-w-sm">
            <Search aria-hidden className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
            <input value={q} onChange={e => setQ(e.target.value)} placeholder={searchPlaceholder[tab]}
              aria-label="بحث" className="eg-input pr-9" />
          </div>
          {(tab === "items" || tab === "balances") && (
            <label className="flex items-center gap-2 text-sm text-text">
              <input type="checkbox" checked={onlyAvailable} onChange={e => setOnlyAvailable(e.target.checked)} />
              المتاح فقط
            </label>
          )}
          {tab === "holds" && (
            <label className="flex items-center gap-2 text-sm text-text">
              <input type="checkbox" checked={showReleased} onChange={e => setShowReleased(e.target.checked)} />
              إظهار الحجوزات المفكوكة
            </label>
          )}
        </div>
      </PageHeader>

      <PageBody>
        {holdsError && (
          <FormError>تعذّر تحميل الحجوزات، ولن يعمل الحجز حتى يُضاف جدول الحجوزات (051). ({holdsError})</FormError>
        )}

        {/* ── أوامر العمل وبنودها ── */}
        {tab === "orders" && (
          filteredOrders.length === 0 ? (
            <div className="eg-card"><EmptyState icon={ClipboardList} message="لا توجد أوامر عمل" /></div>
          ) : (
            <div className="eg-card !p-0 overflow-x-auto">
              <table className="eg-table min-w-[720px]">
                <thead>
                  <tr>
                    <th className="w-40">رقم الأمر</th><th>العميل / المشروع</th>
                    <th className="w-20 text-center">البنود</th><th className="w-24 text-center">الكمية</th>
                    <th className="w-28"><span className="sr-only">إجراءات</span></th>
                  </tr>
                </thead>
                <tbody>
                  {filteredOrders.map(o => {
                    const list = itemsByWo.get(o.id) ?? [];
                    const open = openWo === o.id;
                    return (
                      <Fragment key={o.id}>
                        <tr onClick={() => setOpenWo(open ? null : o.id)} className={cn("cursor-pointer", open && "bg-accent/[0.06]")}>
                          <td className="font-mono text-xs font-semibold text-text">{o.wo_number}</td>
                          <td className="text-sm">
                            {[o.client_name, o.project_name].filter(Boolean).join(" — ") || <span className="text-subtext">—</span>}
                          </td>
                          <td className="text-center tabular-nums">{list.length}</td>
                          <td className="text-center tabular-nums">{fmt(list.reduce((a, i) => a + i.qty, 0))}</td>
                          <td className="text-end">
                            <button type="button" aria-expanded={open} aria-label={`بنود ${o.wo_number}`} className="eg-icon-btn">
                              <ChevronDown className={cn("size-4 transition-transform", open && "rotate-180 text-accent")} />
                            </button>
                          </td>
                        </tr>
                        {open && (
                          <tr>
                            <td colSpan={5} className="bg-accent/[0.03] p-3 hover:bg-accent/[0.03]">
                              {list.length === 0 ? (
                                <p className="text-xs text-subtext">لا توجد بنود لهذا الأمر</p>
                              ) : (
                                <table className="eg-table">
                                  <thead>
                                    <tr>
                                      <th className="w-14">البند</th><th>الوصف</th><th className="w-28">رقم القطعة</th>
                                      <th className="w-20 text-center">الكمية</th><th className="w-28">الحالة</th>
                                      <th className="w-28">التشغيل</th><th className="w-28">التسليم المتوقع</th>
                                      <th className="w-24 text-center">محجوز له</th><th className="w-24" />
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {list.map(i => (
                                      <tr key={i.id}>
                                        <td className="tabular-nums">{i.item_no}</td>
                                        <td>{i.description}</td>
                                        <td className="font-mono text-xs">{i.part_no || "—"}</td>
                                        <td className="text-center tabular-nums">{fmt(i.qty)}</td>
                                        <td>{i.status ? <Badge label={ITEM_STATUS[i.status] ?? i.status} /> : "—"}</td>
                                        <td>{i.job_status ? <Badge label={i.job_status} /> : "—"}</td>
                                        <td className="tabular-nums text-xs">{i.expected_delivery || "—"}</td>
                                        <td className="text-center tabular-nums">{heldByWoItem.get(i.id) ? fmt(heldByWoItem.get(i.id)!) : "—"}</td>
                                        <td className="text-end">
                                          <button type="button" className="eg-btn-ghost eg-btn-xs"
                                            onClick={() => { setBomWo(o.id); setTab("bom"); setQ(""); }}>
                                            <ListTree className="size-3" />المواد
                                          </button>
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              )}
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        )}

        {/* ── قوائم المواد ── */}
        {tab === "bom" && (
          <BomView
            orders={orders} bomWo={bomWo} setBomWo={setBomWo} search={s}
            woItems={bomWo ? itemsByWo.get(bomWo) ?? [] : []}
            bom={bom.filter(b => b.work_order_id === bomWo)}
            totalBom={totalBom.filter(b => b.wo_id === bomWo)}
            whItemByPart={whItemByPart} totalsByItem={totalsByItem} heldByWoItem={heldByWoItem}
            onHold={canHold ? (itemId, woItemId) => setHoldFor({ itemId, woItemId }) : undefined}
            plannerName={plannerName}
          />
        )}

        {/* ── أصناف المخزن ── */}
        {tab === "items" && (
          filteredWhItems.length === 0 ? (
            <div className="eg-card"><EmptyState icon={Boxes} message="لا توجد أصناف" /></div>
          ) : (
            <div className="eg-card !p-0 overflow-x-auto">
              <table className="eg-table min-w-[820px]">
                <thead>
                  <tr>
                    <th className="w-32">الكود</th><th>الصنف</th><th className="w-28">رقم القطعة</th><th className="w-28">الفئة</th>
                    <th className="w-24">الرصيد</th><th className="w-24">المحجوز</th><th className="w-24">المتاح</th><th className="w-20" />
                  </tr>
                </thead>
                <tbody>
                  {filteredWhItems.map(i => {
                    const t = totalsByItem.get(i.id) ?? { onHand: 0, reserved: 0, available: 0 };
                    const low = t.available < i.min_qty;
                    return (
                      <tr key={i.id} className={cn(i.status !== "ACTIVE" && "opacity-60")}>
                        <td className="font-mono text-xs">{i.code}</td>
                        <td>{itemName(i)}</td>
                        <td className="font-mono text-xs">{i.part_no || "—"}</td>
                        <td className="text-xs">{i.category || "—"}</td>
                        <td className="tabular-nums">{fmt(t.onHand)} <span className="text-xs text-subtext">{i.unit}</span></td>
                        <td className="tabular-nums text-subtext">{fmt(t.reserved)}</td>
                        <td className={cn("tabular-nums font-semibold", low ? "text-danger" : "text-text")}>{fmt(t.available)}</td>
                        <td className="text-end">
                          {canHold && t.available > 0 && i.status === "ACTIVE" && (
                            <button type="button" className="eg-btn-ghost eg-btn-xs" onClick={() => setHoldFor({ itemId: i.id, woItemId: null })}>
                              <Lock className="size-3" />حجز
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        )}

        {/* ── أرصدة المخزن ── */}
        {tab === "balances" && (
          filteredBalances.length === 0 ? (
            <div className="eg-card"><EmptyState icon={Warehouse} message="لا توجد أرصدة" /></div>
          ) : (
            <div className="eg-card !p-0 overflow-x-auto">
              <table className="eg-table min-w-[860px]">
                <thead>
                  <tr>
                    <th className="w-32">الكود</th><th>الصنف</th><th className="w-28">الموقع</th><th className="w-24">الدفعة</th>
                    <th className="w-24">الكمية</th><th className="w-24">المحجوز</th><th className="w-24">المتاح</th><th className="w-20" />
                  </tr>
                </thead>
                <tbody>
                  {filteredBalances.map(b => {
                    const it = whItemById.get(b.item_id);
                    const holdable = canHold && b.qty_available > 0 && b.location?.level !== "QUARANTINE" && it?.status === "ACTIVE";
                    return (
                      <tr key={b.id}>
                        <td className="font-mono text-xs">{it?.code ?? "—"}</td>
                        <td>{itemName(it)}</td>
                        <td className="font-mono text-xs">
                          {b.location?.code ?? "—"}
                          {b.location?.level === "QUARANTINE" && <span className="ms-1"><Badge label="حجر" tone="warning" dot={false} /></span>}
                        </td>
                        <td className="font-mono text-xs">{b.batch_no || b.serial_no || "—"}</td>
                        <td className="tabular-nums">{fmt(b.qty_on_hand)} <span className="text-xs text-subtext">{it?.unit}</span></td>
                        <td className="tabular-nums text-subtext">{fmt(b.qty_reserved)}</td>
                        <td className="tabular-nums font-semibold text-text">{fmt(b.qty_available)}</td>
                        <td className="text-end">
                          {holdable && (
                            <button type="button" className="eg-btn-ghost eg-btn-xs"
                              onClick={() => setHoldFor({ itemId: b.item_id, woItemId: null, balanceId: b.id })}>
                              <Lock className="size-3" />حجز
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        )}

        {/* ── الحجوزات ── */}
        {tab === "holds" && (
          filteredHolds.length === 0 ? (
            <div className="eg-card">
              <EmptyState icon={Lock} message="لا توجد حجوزات" description="احجز رصيدًا من تبويب الأصناف أو الأرصدة أو قوائم المواد." />
            </div>
          ) : (
            <div className="eg-card !p-0 overflow-x-auto">
              <table className="eg-table min-w-[860px]">
                <thead>
                  <tr>
                    <th>الصنف</th><th className="w-28">الموقع</th><th className="w-24">الكمية</th>
                    <th className="w-36">بند أمر العمل</th><th>ملاحظة</th><th className="w-28">التاريخ</th><th className="w-28" />
                  </tr>
                </thead>
                <tbody>
                  {filteredHolds.map(h => {
                    const it = whItemById.get(h.item_id);
                    const loc = balances.find(b => b.id === h.inventory_id)?.location;
                    return (
                      <tr key={h.id} className={cn(h.status !== "ACTIVE" && "opacity-60")}>
                        <td>
                          <span className="font-mono text-xs text-subtext">{it?.code}</span> {itemName(it)}
                        </td>
                        <td className="font-mono text-xs">{loc?.code ?? "—"}</td>
                        <td className="tabular-nums font-semibold">{fmt(h.qty)} <span className="text-xs text-subtext">{it?.unit}</span></td>
                        <td className="font-mono text-xs">{woItemLabel(h.work_order_item_id)}</td>
                        <td className="text-xs">{h.note || "—"}</td>
                        <td className="tabular-nums text-xs">{h.created_at.slice(0, 10)}</td>
                        <td className="text-end">
                          {h.status === "ACTIVE" && canHold ? (
                            <button type="button" className="eg-btn-ghost eg-btn-xs" onClick={() => release(h)}>
                              <LockOpen className="size-3" />فك الحجز
                            </button>
                          ) : h.status === "ACTIVE" ? null : (
                            <Badge label="مفكوك" tone="neutral" dot={false} />
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        )}
      </PageBody>

      <HoldModal
        target={holdFor}
        onClose={() => setHoldFor(null)}
        whItem={holdFor ? whItemById.get(holdFor.itemId) ?? null : null}
        balances={holdFor ? balances.filter(b => b.item_id === holdFor.itemId && b.qty_available > 0 && b.location?.level !== "QUARANTINE") : []}
        orders={orders} itemsByWo={itemsByWo} woItemById={woItemById}
        onDone={() => { setHoldFor(null); router.refresh(); }}
      />
    </Page>
  );
}

/* ─────────── تبويب قوائم المواد ─────────── */
function BomView({
  orders, bomWo, setBomWo, search, woItems, bom, totalBom, whItemByPart, totalsByItem, heldByWoItem, onHold, plannerName,
}: {
  orders: Order[]; bomWo: number | null; setBomWo: (id: number | null) => void; search: string;
  woItems: WoItem[]; bom: BomLine[]; totalBom: TotalBomLine[];
  whItemByPart: Map<string, WhItem>; totalsByItem: Map<number, { available: number }>;
  heldByWoItem: Map<number, number>; onHold?: (itemId: number, woItemId: number | null) => void;
  plannerName: string | null;
}) {
  const toast = useToast();
  const [itemFilter, setItemFilter] = useState<string>("");
  // السطور المختارة لطلب الشراء: "t<id>" من الإجمالي و "b<id>" من مواد البنود، والقيمة = الكمية المطلوبة
  const [sel, setSel] = useState<Record<string, string>>({});
  const [creating, setCreating] = useState(false);
  const match = (l: { description: string; part_no: string | null }) =>
    !search || norm(l.description).includes(search) || norm(l.part_no).includes(search);
  // نفس المادة في الإجمالي وفي البنود: برقم القطعة، ولو مفيش فبالوصف
  const matKey = (l: { description: string; part_no: string | null }) => norm(l.part_no) || `d:${norm(l.description)}`;

  // المواد المختارة من الإجمالي بتغطي نفس المادة في قوائم البنود (ماتتحسبش مرتين)
  const totalKeys = new Set(totalBom.filter(l => sel[`t${l.id}`] !== undefined).map(matKey));
  const isCovered = (l: BomLine) => totalKeys.has(matKey(l));

  const toggle = (key: string, qty: number, on: boolean) =>
    setSel(prev => {
      const next = { ...prev };
      if (on) next[key] = String(qty); else delete next[key];
      return next;
    });
  const setQty = (key: string, v: string) => setSel(prev => ({ ...prev, [key]: v }));

  // مطابقة سطر المواد بصنف في المخزن (برقم القطعة) ومتاحه
  const stockCell = (partNo: string | null, woItemId: number | null) => {
    const wh = partNo ? whItemByPart.get(norm(partNo)) : undefined;
    if (!wh) return <span className="text-xs text-subtext">غير مطابق</span>;
    const avail = totalsByItem.get(wh.id)?.available ?? 0;
    return (
      <div className="flex items-center justify-end gap-2">
        <span className={cn("tabular-nums text-xs", avail > 0 ? "text-success" : "text-danger")}>
          {fmt(avail)} <span className="text-subtext">{wh.unit}</span>
        </span>
        {onHold && avail > 0 && wh.status === "ACTIVE" && (
          <button type="button" className="eg-btn-ghost eg-btn-xs" onClick={() => onHold(wh.id, woItemId)}>
            <Lock className="size-3" />حجز
          </button>
        )}
      </div>
    );
  };

  // خانة الكمية المطلوبة للسطر المختار
  const qtyCell = (key: string, unit: string | null) => sel[key] === undefined ? (
    <span className="text-xs text-subtext">—</span>
  ) : (
    <div className="flex items-center gap-1">
      <input type="number" inputMode="decimal" min="0" step="any" value={sel[key]}
        onChange={e => setQty(key, e.target.value)} aria-label="الكمية المطلوبة"
        className="eg-input eg-input-sm w-20 tabular-nums" />
      <span className="text-xs text-subtext">{unit}</span>
    </div>
  );

  const lines = bom.filter(l => match(l) && (!itemFilter || String(l.work_order_item_id) === itemFilter));
  const totalLines = totalBom.filter(match);
  const byItem = new Map<number | null, BomLine[]>();
  lines.forEach(l => byItem.set(l.work_order_item_id, [...(byItem.get(l.work_order_item_id) ?? []), l]));
  const itemLabel = (id: number | null) => {
    const it = woItems.find(i => i.id === id);
    return it ? `البند ${it.item_no} — ${it.description} (الكمية ${fmt(it.qty)})` : "بدون بند";
  };

  // سطور طلب الشراء: المختار من الإجمالي، وبعده المختار من البنود (مجمّع بالمادة) لو مش متغطي من الإجمالي
  const selectedTotal = totalBom.filter(l => sel[`t${l.id}`] !== undefined);
  const selectedItemized = bom.filter(l => sel[`b${l.id}`] !== undefined && !isCovered(l));
  const reqCount = selectedTotal.length + new Set(selectedItemized.map(matKey)).size;

  const createRequest = async () => {
    const wo = orders.find(o => o.id === bomWo);
    if (!wo || reqCount === 0 || creating) return;
    const reqLines: RequisitionLine[] = selectedTotal.map(l => ({
      description: l.description, partNo: l.part_no, unit: l.unit, qty: Number(sel[`t${l.id}`]),
    }));
    const grouped = new Map<string, RequisitionLine>();
    selectedItemized.forEach(l => {
      const k = matKey(l);
      const prev = grouped.get(k);
      const q = Number(sel[`b${l.id}`]);
      if (prev) prev.qty += q;
      else grouped.set(k, { description: l.description, partNo: l.part_no, unit: l.unit, qty: q });
    });
    reqLines.push(...Array.from(grouped.values()));
    if (reqLines.some(l => !(l.qty > 0))) { toast.error("أدخل كمية أكبر من صفر لكل سطر مختار"); return; }

    // تاريخ التوريد المطلوب: أقرب تسليم متوقع للبنود المعنية (كل بنود الأمر لو فيه اختيار من الإجمالي)
    const itemIds = new Set(selectedItemized.map(l => l.work_order_item_id));
    const dates = woItems
      .filter(i => selectedTotal.length > 0 || itemIds.has(i.id))
      .map(i => i.expected_delivery).filter((d): d is string => !!d).sort();
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, "0");
    const stamp = `${String(now.getFullYear()).slice(2)}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;

    setCreating(true);
    try {
      // exceljs تقيلة، فبتتحمّل بس لما الزرار يتداس
      const { downloadRequisition } = await import("@/lib/internal-requisition");
      await downloadRequisition({
        serial: `IR-${wo.wo_number}-${stamp}`,
        issuanceDate: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`,
        deliveryDate: dates[0] ?? null,
        supplier: null,
        workOrder: [wo.wo_number, wo.project_name || wo.client_name].filter(Boolean).join(" — "),
        planner: plannerName,
        lines: reqLines,
      });
      toast.success(`تم إنشاء طلب الشراء (${reqLines.length} سطر)`);
    } catch (e) {
      toast.error((e as Error).message);
    }
    setCreating(false);
  };

  // اختيار كل السطور الظاهرة في جدول
  const allChecked = (keys: string[]) => keys.length > 0 && keys.every(k => sel[k] !== undefined);
  const toggleAll = (rows: { key: string; qty: number }[], on: boolean) =>
    setSel(prev => {
      const next = { ...prev };
      rows.forEach(r => { if (on) next[r.key] = next[r.key] ?? String(r.qty); else delete next[r.key]; });
      return next;
    });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <select value={bomWo ?? ""} onChange={e => { setBomWo(e.target.value ? Number(e.target.value) : null); setItemFilter(""); setSel({}); }}
          aria-label="أمر العمل" className="eg-select w-auto max-w-full">
          <option value="">اختر أمر العمل</option>
          {orders.map(o => <option key={o.id} value={o.id}>{[o.wo_number, o.client_name, o.project_name].filter(Boolean).join(" — ")}</option>)}
        </select>
        {woItems.length > 0 && (
          <select value={itemFilter} onChange={e => setItemFilter(e.target.value)} aria-label="البند" className="eg-select w-auto max-w-full">
            <option value="">كل البنود</option>
            {woItems.map(i => <option key={i.id} value={i.id}>البند {i.item_no} — {i.description}</option>)}
          </select>
        )}
        <button type="button" onClick={createRequest} disabled={!bomWo || reqCount === 0 || creating}
          className="eg-btn-primary ms-auto">
          {creating ? <Spinner className="size-3.5" /> : <FileSpreadsheet className="size-3.5" />}
          إنشاء طلب شراء
          {reqCount > 0 && <span className="tabular-nums">({reqCount})</span>}
        </button>
      </div>

      {!bomWo ? (
        <div className="eg-card"><EmptyState icon={ListTree} message="اختر أمر عمل لعرض قوائم المواد" /></div>
      ) : (
        <>
          {/* قائمة المواد الإجمالية (مكتب التصميم) */}
          <section className="eg-card !p-0 overflow-x-auto">
            <div className="border-b border-border/60 px-4 py-2.5 text-sm font-semibold text-text">
              قائمة المواد الإجمالية <span className="text-xs font-normal text-subtext">({totalLines.length})</span>
            </div>
            {totalLines.length === 0 ? (
              <p className="px-4 py-3 text-xs text-subtext">لا توجد قائمة مواد إجمالية لهذا الأمر</p>
            ) : (
              <table className="eg-table min-w-[880px]">
                <thead>
                  <tr>
                    <th className="w-10">
                      <input type="checkbox" aria-label="اختيار كل سطور الإجمالي"
                        checked={allChecked(totalLines.map(l => `t${l.id}`))}
                        onChange={e => toggleAll(totalLines.map(l => ({ key: `t${l.id}`, qty: l.qty })), e.target.checked)} />
                    </th>
                    <th className="w-12">م</th><th>الوصف</th><th className="w-32">رقم القطعة</th>
                    <th className="w-24 text-center">الكمية</th><th className="w-32">المطلوب</th>
                    <th>ملاحظات</th><th className="w-40 text-end">المتاح في المخزن</th>
                  </tr>
                </thead>
                <tbody>
                  {totalLines.map(l => {
                    const key = `t${l.id}`;
                    return (
                      <tr key={l.id} className={cn(sel[key] !== undefined && "bg-accent/[0.06]")}>
                        <td>
                          <input type="checkbox" checked={sel[key] !== undefined} aria-label={`اختيار ${l.description}`}
                            onChange={e => toggle(key, l.qty, e.target.checked)} />
                        </td>
                        <td className="tabular-nums">{l.s_no ?? "—"}</td>
                        <td>{l.description}</td>
                        <td className="font-mono text-xs">{l.part_no || "—"}</td>
                        <td className="text-center tabular-nums">{fmt(l.qty)} <span className="text-xs text-subtext">{l.unit}</span></td>
                        <td>{qtyCell(key, l.unit)}</td>
                        <td className="text-xs">{l.remark || "—"}</td>
                        <td>{stockCell(l.part_no, null)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </section>

          {/* مواد الأقسام لكل بند */}
          {byItem.size === 0 ? (
            <div className="eg-card"><EmptyState icon={ListTree} message="لا توجد مواد أقسام لهذا الأمر" /></div>
          ) : Array.from(byItem.entries()).map(([itemId, list]) => {
            const free = list.filter(l => !isCovered(l));
            return (
              <section key={itemId ?? "none"} className="eg-card !p-0 overflow-x-auto">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 px-4 py-2.5">
                  <span className="text-sm font-semibold text-text">{itemLabel(itemId)}</span>
                  {itemId && heldByWoItem.get(itemId) ? (
                    <span className="text-xs text-subtext">محجوز له: <span className="tabular-nums">{fmt(heldByWoItem.get(itemId)!)}</span></span>
                  ) : null}
                </div>
                <table className="eg-table min-w-[940px]">
                  <thead>
                    <tr>
                      <th className="w-10">
                        <input type="checkbox" aria-label="اختيار كل سطور البند"
                          checked={allChecked(free.map(l => `b${l.id}`))} disabled={free.length === 0}
                          onChange={e => toggleAll(free.map(l => ({ key: `b${l.id}`, qty: l.qty })), e.target.checked)} />
                      </th>
                      <th className="w-12">م</th><th>الوصف</th><th className="w-32">رقم القطعة</th><th className="w-28">القسم</th>
                      <th className="w-24 text-center">الكمية</th><th className="w-24 text-center">المصروف</th>
                      <th className="w-32">المطلوب</th><th className="w-40 text-end">المتاح في المخزن</th>
                    </tr>
                  </thead>
                  <tbody>
                    {list.map(l => {
                      const key = `b${l.id}`;
                      const covered = isCovered(l);
                      const on = covered || sel[key] !== undefined;
                      return (
                        <tr key={l.id} className={cn(on && "bg-accent/[0.06]")}>
                          <td>
                            <input type="checkbox" checked={on} disabled={covered}
                              title={covered ? "مختارة من قائمة المواد الإجمالية" : undefined}
                              aria-label={`اختيار ${l.description}`}
                              onChange={e => toggle(key, l.qty, e.target.checked)} />
                          </td>
                          <td className="tabular-nums">{l.s_no ?? "—"}</td>
                          <td>{l.description}{l.remark && <p className="text-[11px] text-subtext">{l.remark}</p>}</td>
                          <td className="font-mono text-xs">{l.part_no || "—"}</td>
                          <td className="text-xs">{l.department || "—"}</td>
                          <td className="text-center tabular-nums">{fmt(l.qty)} <span className="text-xs text-subtext">{l.unit}</span></td>
                          <td className="text-center tabular-nums">{fmt(l.qty_dispensed)}</td>
                          <td>{covered ? <span className="text-xs text-accent">من الإجمالي</span> : qtyCell(key, l.unit)}</td>
                          <td>{stockCell(l.part_no, l.work_order_item_id)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </section>
            );
          })}
        </>
      )}
    </div>
  );
}

/* ─────────── نافذة الحجز ─────────── */
function HoldModal({ target, onClose, whItem, balances, orders, itemsByWo, woItemById, onDone }: {
  target: { itemId: number; woItemId: number | null; balanceId?: number } | null;
  onClose: () => void; whItem: WhItem | null; balances: Balance[];
  orders: Order[]; itemsByWo: Map<number, WoItem[]>; woItemById: Map<number, WoItem>; onDone: () => void;
}) {
  const toast = useToast();
  const [key, setKey] = useState<string>("");
  const [balanceId, setBalanceId] = useState("");
  const [qty, setQty] = useState("");
  const [woId, setWoId] = useState("");
  const [woItemId, setWoItemId] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  // تهيئة النموذج كل ما يتفتح لهدف جديد
  const targetKey = target ? `${target.itemId}-${target.woItemId ?? ""}-${target.balanceId ?? ""}` : "";
  if (target && key !== targetKey) {
    setKey(targetKey);
    const first = target.balanceId ?? balances[0]?.id;
    setBalanceId(first ? String(first) : "");
    setQty("");
    const wi = target.woItemId ? woItemById.get(target.woItemId) : undefined;
    setWoId(wi ? String(wi.wo_id) : "");
    setWoItemId(wi ? String(wi.id) : "");
    setNote("");
    setError("");
  }
  if (!target && key) setKey("");

  const bal = balances.find(b => String(b.id) === balanceId);

  const save = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (saving) return;
    const n = Number(qty);
    if (!bal) { setError("اختر الموقع الذي سيُحجز منه"); return; }
    if (!(n > 0)) { setError("أدخل كمية أكبر من صفر"); return; }
    if (n > bal.qty_available) { setError(`الكمية أكبر من المتاح في الموقع (${fmt(bal.qty_available)})`); return; }
    setSaving(true); setError("");
    const { error: err } = await supabase.rpc("wh_hold_stock", {
      p_inventory_id: bal.id, p_qty: n, p_work_order_item_id: woItemId ? Number(woItemId) : null, p_note: note.trim() || null,
    });
    setSaving(false);
    if (err) { setError(whError(err.message)); return; }
    toast.success("تم حجز الرصيد");
    onDone();
  };

  return (
    <Modal open={!!target} onClose={onClose} title="حجز رصيد" description={whItem ? `${whItem.code} — ${itemName(whItem)}` : undefined} size="md"
      footer={
        <>
          <button type="button" onClick={onClose} className="eg-btn-ghost">إلغاء</button>
          <button type="submit" form="hold-form" disabled={saving} className="eg-btn-primary">
            {saving ? <Spinner className="size-3.5" /> : <Lock className="size-3.5" />}حجز
          </button>
        </>
      }>
      <form id="hold-form" onSubmit={save} className="space-y-3">
        {balances.length === 0 ? (
          <p className="text-sm text-subtext">لا يوجد رصيد متاح لهذا الصنف.</p>
        ) : (
          <>
            <Field label="الموقع" required>
              <select value={balanceId} onChange={e => setBalanceId(e.target.value)} className="eg-select">
                {balances.map(b => (
                  <option key={b.id} value={b.id}>
                    {b.location?.code ?? "—"}{b.batch_no ? ` · دفعة ${b.batch_no}` : ""}{b.serial_no ? ` · ${b.serial_no}` : ""} — المتاح {fmt(b.qty_available)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="الكمية" required hint={bal ? `المتاح: ${fmt(bal.qty_available)} ${whItem?.unit ?? ""}` : undefined}>
              <input type="number" inputMode="decimal" min="0" step="any" value={qty} onChange={e => setQty(e.target.value)}
                className="eg-input" autoFocus />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="أمر العمل" hint="اختياري">
                <select value={woId} onChange={e => { setWoId(e.target.value); setWoItemId(""); }} className="eg-select">
                  <option value="">بدون</option>
                  {orders.map(o => <option key={o.id} value={o.id}>{o.wo_number}{o.client_name ? ` — ${o.client_name}` : ""}</option>)}
                </select>
              </Field>
              <Field label="البند">
                <select value={woItemId} onChange={e => setWoItemId(e.target.value)} disabled={!woId} className="eg-select">
                  <option value="">بدون</option>
                  {(itemsByWo.get(Number(woId)) ?? []).map(i => <option key={i.id} value={i.id}>البند {i.item_no} — {i.description}</option>)}
                </select>
              </Field>
            </div>
            <Field label="ملاحظة">
              <input value={note} onChange={e => setNote(e.target.value)} className="eg-input" />
            </Field>
            <FormError>{error}</FormError>
            <p className="text-[11px] text-subtext">الكمية المحجوزة لا تُصرف ولا تُحوَّل حتى يُفك الحجز.</p>
          </>
        )}
      </form>
    </Modal>
  );
}
