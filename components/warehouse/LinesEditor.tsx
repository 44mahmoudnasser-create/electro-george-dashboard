"use client";
import Field from "@/components/ui/Field";
import { Plus, Trash2 } from "lucide-react";
import type { WhItemOpt } from "@/lib/warehouse/loaders";

// سطر في نموذج: صنف + كمية (المخزن مش بيتتبع دفعات ولا أرقام تسلسلية، فالـ batch/serial بيتبعتوا فاضيين)
export type LineRow = { key: number; item_id: string; qty: string; batch: string; serial: string };
let seq = 1;
export const newLine = (): LineRow => ({ key: seq++, item_id: "", qty: "1", batch: "", serial: "" });

export default function LinesEditor({ items, rows, onChange }: {
  items: WhItemOpt[]; rows: LineRow[]; onChange: (rows: LineRow[]) => void;
}) {
  const update = (key: number, patch: Partial<LineRow>) =>
    onChange(rows.map(r => (r.key === key ? { ...r, ...patch } : r)));

  return (
    <div className="space-y-2">
      {rows.map((r, idx) => {
        return (
          <div key={r.key} className="grid grid-cols-12 items-end gap-2 rounded-lg border border-border/70 bg-card2/40 p-2">
            <div className="col-span-10 sm:col-span-8">
              <Field label={`الصنف ${idx + 1}`} required>
                <select value={r.item_id} onChange={e => update(r.key, { item_id: e.target.value })} className="eg-select">
                  <option value="">— اختر —</option>
                  {items.map(i => <option key={i.id} value={i.id}>{i.code} — {i.name} ({i.unit})</option>)}
                </select>
              </Field>
            </div>
            <div className="col-span-10 sm:col-span-3">
              <Field label="الكمية" required>
                <input type="number" min="0" step="any" value={r.qty}
                  onChange={e => update(r.key, { qty: e.target.value })} className="eg-input tabular-nums" />
              </Field>
            </div>
            <div className="col-span-2 flex justify-end pb-1 sm:col-span-1">
              <button type="button" onClick={() => onChange(rows.filter(x => x.key !== r.key))}
                disabled={rows.length === 1} className="eg-icon-btn-danger" aria-label="حذف السطر">
                <Trash2 className="size-3.5" />
              </button>
            </div>
          </div>
        );
      })}
      <button type="button" onClick={() => onChange([...rows, newLine()])} className="eg-btn-ghost eg-btn-sm w-full border-dashed">
        <Plus className="size-3.5" />إضافة سطر
      </button>
    </div>
  );
}

// تحويل الصفوف لشكل الـ RPC
export function toRpcLines(rows: LineRow[]) {
  return rows
    .filter(r => r.item_id)
    .map(r => ({ item_id: Number(r.item_id), qty: Number(r.qty), batch: "", serial: "" }));
}
