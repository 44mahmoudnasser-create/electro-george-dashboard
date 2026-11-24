"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import Field, { FormError } from "@/components/ui/Field";
import EmptyState from "@/components/ui/EmptyState";
import Spinner from "@/components/ui/Spinner";
import { Page, PageHeader, PageBody } from "@/components/ui/Page";
import { useToast } from "@/components/ui/Toast";
import LinesEditor, { newLine, toRpcLines, type LineRow } from "@/components/warehouse/LinesEditor";
import { whError } from "@/lib/warehouse/errors";
import type { WhItemOpt, WhLocOpt } from "@/lib/warehouse/loaders";
import { ArrowDownToLine, Save } from "lucide-react";

type Receipt = { id: number; doc_no: string; created_at: string; note: string | null; location: string | undefined; lines: number; total_qty: number };

export default function ReceivingClient({ items, locations, receipts, canReceive }: {
  items: WhItemOpt[]; locations: WhLocOpt[]; receipts: Receipt[]; canReceive: boolean;
}) {
  const toast = useToast();
  const router = useRouter();
  const [locationId, setLocationId] = useState("");
  const [note, setNote] = useState("");
  const [rows, setRows] = useState<LineRow[]>([newLine()]);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const save = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (saving) return;
    if (!locationId) { setError("اختر موقع التخزين"); return; }
    const lines = toRpcLines(rows);
    if (lines.length === 0) { setError("أضِف صنفًا واحدًا على الأقل"); return; }
    setSaving(true); setError("");
    const { error: rpcErr } = await supabase.rpc("post_receiving", {
      p_location_id: Number(locationId), p_note: note.trim() || null, p_lines: lines,
    });
    setSaving(false);
    if (rpcErr) { setError(whError(rpcErr.message)); return; }
    toast.success("تم تسجيل الاستلام وتحديث الأرصدة");
    setRows([newLine()]); setNote("");
    router.refresh();
  };

  return (
    <Page width="6xl">
      <PageHeader title="استلام المخزن" icon={ArrowDownToLine} subtitle="استلام من المشتريات أو الإنتاج" />
      <PageBody>
        {canReceive ? (
          <form onSubmit={save} className="eg-card space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="موقع التخزين" required>
                <select value={locationId} onChange={e => setLocationId(e.target.value)} className="eg-select">
                  <option value="">— اختر —</option>
                  {locations.map(l => <option key={l.id} value={l.id}>{l.code} — {l.name}</option>)}
                </select>
              </Field>
              <Field label="ملاحظة">
                <input value={note} onChange={e => setNote(e.target.value)} className="eg-input" />
              </Field>
            </div>
            <LinesEditor items={items} rows={rows} onChange={setRows} />
            <FormError>{error}</FormError>
            <button type="submit" disabled={saving} className="eg-btn-primary w-full">
              {saving ? <Spinner /> : <Save className="size-4" />}
              {saving ? "جارٍ الحفظ..." : "تسجيل الاستلام"}
            </button>
          </form>
        ) : null}

        <h2 className="mb-2 mt-6 text-sm font-semibold text-text">آخر الاستلامات</h2>
        {receipts.length === 0 ? (
          <div className="eg-card"><EmptyState message="لا توجد استلامات بعد" /></div>
        ) : (
          <div className="eg-card !p-0 overflow-x-auto">
            <table className="eg-table min-w-[560px]">
              <thead><tr><th>الرقم</th><th>التاريخ</th><th>الموقع</th><th>البنود</th><th>إجمالي الكمية</th><th>ملاحظة</th></tr></thead>
              <tbody>
                {receipts.map(r => (
                  <tr key={r.id}>
                    <td className="font-mono text-xs">{r.doc_no}</td>
                    <td className="tabular-nums text-xs text-subtext">{new Date(r.created_at).toLocaleString("ar-EG")}</td>
                    <td className="font-mono text-xs">{r.location ?? "—"}</td>
                    <td className="tabular-nums">{r.lines}</td>
                    <td className="tabular-nums">{r.total_qty}</td>
                    <td className="text-subtext">{r.note ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </PageBody>
    </Page>
  );
}
