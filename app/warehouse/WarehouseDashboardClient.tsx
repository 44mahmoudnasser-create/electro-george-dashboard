"use client";
import { itemName, itemSearchText } from "@/lib/warehouse/labels";
import { Page, PageHeader, PageBody } from "@/components/ui/Page";
import EmptyState from "@/components/ui/EmptyState";
import Badge from "@/components/ui/Badge";
import { cn } from "@/lib/utils";
import { Warehouse, AlertTriangle, MapPin, Boxes, ArrowLeftRight } from "lucide-react";

export type WhDashboardData = {
  itemsCount: number;
  locationsCount: number;
  lowStock: { id: number; code: string; name: string; unit: string; min_qty: number; available: number }[];
  byLocation: { id: number; code: string; name: string; available: number }[];
  recent: {
    id: number; txn_type: string; qty_change: number; created_at: string;
    item: { code: string; name: string; unit: string } | null;
    location: { code: string } | null;
  }[];
};

const TXN_LABEL: Record<string, string> = {
  RECEIVE: "استلام", ISSUE: "صرف", TRANSFER_OUT: "تحويل (خروج)", TRANSFER_IN: "تحويل (دخول)",
  RETURN_IN: "مرتجع", ADJUST: "تسوية", COUNT_ADJUST: "تسوية جرد", RESERVE: "حجز", RELEASE: "إلغاء الحجز",
};

export default function WarehouseDashboardClient({ data }: { data: WhDashboardData }) {
  const cards = [
    { label: "الأصناف النشطة", value: data.itemsCount, icon: Boxes },
    { label: "المواقع النشطة", value: data.locationsCount, icon: MapPin },
    { label: "أصناف تحت الحد الأدنى", value: data.lowStock.length, icon: AlertTriangle, tone: data.lowStock.length ? "warning" : "neutral" },
    { label: "آخر الحركات", value: data.recent.length, icon: ArrowLeftRight },
  ] as const;

  return (
    <Page width="6xl">
      <PageHeader title="المخزن" icon={Warehouse} subtitle="ملخص الأرصدة والحركات" />
      <PageBody>
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          {cards.map(c => (
            <div key={c.label} className="eg-card flex items-center gap-3 !p-4">
              <c.icon aria-hidden className={cn("size-5", "tone" in c && c.tone === "warning" ? "text-warning" : "text-accent")} />
              <div>
                <div className="text-xs text-subtext">{c.label}</div>
                <div className="text-xl font-bold tabular-nums text-text">{c.value}</div>
              </div>
            </div>
          ))}
        </div>

        <div className="mt-4 grid gap-4 xl:grid-cols-2">
          <section className="eg-card !p-0 overflow-hidden">
            <h2 className="px-4 py-3 text-sm font-semibold text-text">أصناف تحت الحد الأدنى</h2>
            {data.lowStock.length === 0 ? (
              <EmptyState compact message="لا توجد أصناف تحت الحد الأدنى" />
            ) : (
              <div className="overflow-x-auto">
                <table className="eg-table min-w-[420px]">
                  <thead><tr><th>الكود</th><th>الصنف</th><th className="w-24">المتاح</th><th className="w-24">الحد الأدنى</th></tr></thead>
                  <tbody>
                    {data.lowStock.map(it => (
                      <tr key={it.id}>
                        <td className="font-mono text-xs">{it.code}</td>
                        <td>{itemName(it)}</td>
                        <td className="tabular-nums text-danger">{it.available} {it.unit}</td>
                        <td className="tabular-nums">{Number(it.min_qty)} {it.unit}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="eg-card !p-0 overflow-hidden">
            <h2 className="px-4 py-3 text-sm font-semibold text-text">الرصيد حسب الموقع</h2>
            {data.byLocation.length === 0 ? (
              <EmptyState compact message="لا توجد أرصدة مسجَّلة في المواقع" />
            ) : (
              <div className="overflow-x-auto">
                <table className="eg-table min-w-[320px]">
                  <thead><tr><th>الموقع</th><th>الاسم</th><th className="w-28">المتاح (إجمالي)</th></tr></thead>
                  <tbody>
                    {data.byLocation.map(l => (
                      <tr key={l.id}>
                        <td className="font-mono text-xs">{l.code}</td>
                        <td>{l.name}</td>
                        <td className="tabular-nums">{l.available}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>

        <section className="eg-card mt-4 !p-0 overflow-hidden">
          <h2 className="px-4 py-3 text-sm font-semibold text-text">آخر الحركات</h2>
          {data.recent.length === 0 ? (
            <EmptyState compact message="لم تُسجَّل حركات مخزنية بعد" />
          ) : (
            <div className="overflow-x-auto">
              <table className="eg-table min-w-[560px]">
                <thead><tr><th>التاريخ</th><th>النوع</th><th>الصنف</th><th>الموقع</th><th className="w-28">الكمية</th></tr></thead>
                <tbody>
                  {data.recent.map(r => (
                    <tr key={r.id}>
                      <td className="tabular-nums text-xs text-subtext">{new Date(r.created_at).toLocaleString("ar-EG")}</td>
                      <td><Badge label={TXN_LABEL[r.txn_type] ?? r.txn_type} tone="neutral" dot={false} /></td>
                      <td>{r.item ? `${r.item.code} — ${itemName(r.item)}` : "—"}</td>
                      <td className="font-mono text-xs">{r.location?.code ?? "—"}</td>
                      <td className={cn("tabular-nums", r.qty_change < 0 ? "text-danger" : "text-accent")}>{r.qty_change}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </PageBody>
    </Page>
  );
}
