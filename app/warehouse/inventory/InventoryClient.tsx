"use client";
import { itemName, itemSearchText } from "@/lib/warehouse/labels";
import { useMemo, useState } from "react";
import EmptyState from "@/components/ui/EmptyState";
import Badge from "@/components/ui/Badge";
import { Page, PageHeader, PageBody } from "@/components/ui/Page";
import { cn } from "@/lib/utils";
import { Boxes, Search } from "lucide-react";

export type WhBalance = {
  id: number;
  batch_no: string;
  serial_no: string;
  qty_on_hand: number;
  qty_reserved: number;
  qty_available: number;
  item: { code: string; name: string; unit: string; min_qty: number } | null;
  location: { code: string; name: string } | null;
};

export default function InventoryClient({ rows, locations }: {
  rows: WhBalance[]; locations: { id: number; code: string; name: string }[];
}) {
  const [q, setQ] = useState("");
  const [locCode, setLocCode] = useState("");
  const [onlyStock, setOnlyStock] = useState(false);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    return rows.filter(r => {
      if (onlyStock && r.qty_on_hand === 0) return false;
      if (locCode && r.location?.code !== locCode) return false;
      if (!s) return true;
      return (r.item?.code ?? "").toLowerCase().includes(s) || itemSearchText(r.item).includes(s);
    });
  }, [rows, q, locCode, onlyStock]);

  // بنقرّب لـ 3 منازل عشان أخطاء الفاصلة العايمة (زي 1629456.5519999992) متظهرش
  const totalAvail = Number(filtered.reduce((a, r) => a + r.qty_available, 0).toFixed(3));

  return (
    <Page width="6xl">
      <PageHeader
        title="أرصدة المخزن"
        icon={Boxes}
        subtitle={<span className="tabular-nums">{filtered.length} سطر · إجمالي المتاح {totalAvail}</span>}
      />
      <PageBody>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <div className="relative w-full max-w-xs">
            <Search aria-hidden className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
            <input value={q} onChange={e => setQ(e.target.value)} placeholder="بحث بالكود أو الاسم" className="eg-input pr-9" />
          </div>
          <select value={locCode} onChange={e => setLocCode(e.target.value)} className="eg-select w-auto">
            <option value="">كل المواقع</option>
            {locations.map(l => <option key={l.id} value={l.code}>{l.code} — {l.name}</option>)}
          </select>
          <label className="flex items-center gap-2 text-sm text-text">
            <input type="checkbox" checked={onlyStock} onChange={e => setOnlyStock(e.target.checked)} />
            الأصناف المتوفرة بس
          </label>
        </div>

        {filtered.length === 0 ? (
          <div className="eg-card">
            <EmptyState icon={Boxes} message="مفيش أرصدة" description="الأرصدة هتظهر بعد أول استلام أو تسوية." />
          </div>
        ) : (
          <div className="eg-card !p-0 overflow-x-auto">
            <table className="eg-table min-w-[760px]">
              <thead>
                <tr>
                  <th className="w-32">الكود</th><th>الصنف</th><th className="w-28">الموقع</th>
                  <th className="w-24">باتش</th><th className="w-24">سيريال</th>
                  <th className="w-24">الكمية</th><th className="w-24">المحجوز</th><th className="w-24">المتاح</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map(r => {
                  const low = r.item && r.qty_available < Number(r.item.min_qty);
                  return (
                    <tr key={r.id}>
                      <td className="font-mono text-xs">{r.item?.code ?? "—"}</td>
                      <td>{itemName(r.item)}</td>
                      <td className="font-mono text-xs">{r.location?.code ?? "—"}</td>
                      <td className="font-mono text-xs">{r.batch_no || "—"}</td>
                      <td className="font-mono text-xs">{r.serial_no || "—"}</td>
                      <td className="tabular-nums">{r.qty_on_hand} {r.item?.unit}</td>
                      <td className="tabular-nums text-subtext">{r.qty_reserved}</td>
                      <td className={cn("tabular-nums font-semibold", low ? "text-danger" : "text-text")}>
                        {r.qty_available}
                        {low && <span className="mr-1"><Badge label="تحت الحد" tone="warning" dot={false} /></span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </PageBody>
    </Page>
  );
}
