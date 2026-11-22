"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import Field, { FormError } from "@/components/ui/Field";
import EmptyState from "@/components/ui/EmptyState";
import Spinner from "@/components/ui/Spinner";
import { Page, PageHeader, PageBody } from "@/components/ui/Page";
import { useToast } from "@/components/ui/Toast";
import { whError } from "@/lib/warehouse/errors";
import type { WhBalanceOpt, WhLocOpt } from "@/lib/warehouse/loaders";
import { ArrowLeftRight, Save } from "lucide-react";

export type WhTransfer = {
  id: number; doc_no: string; created_at: string; note: string | null;
  from: string; to: string; item: string; qty: number; unit: string;
};

export default function TransfersClient({ balances, locations, transfers, canTransfer }: {
  balances: WhBalanceOpt[]; locations: WhLocOpt[]; transfers: WhTransfer[]; canTransfer: boolean;
}) {
  const toast = useToast();
  const router = useRouter();
  const [sourceId, setSourceId] = useState("");
  const [toLocation, setToLocation] = useState("");
  const [qty, setQty] = useState("1");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const source = balances.find(b => String(b.id) === sourceId);

  const save = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (saving) return;
    if (!source) { setError("اختار الرصيد اللي هتحول منه"); return; }
    if (!toLocation) { setError("اختار موقع الوصول"); return; }
    setSaving(true); setError("");
    const { error: rpcErr } = await supabase.rpc("post_transfer", {
      p_item_id: source.item_id,
      p_from: source.location_id,
      p_to: Number(toLocation),
      p_qty: Number(qty),
      p_batch: source.batch_no,
      p_serial: source.serial_no,
      p_note: note.trim() || null,
    });
    setSaving(false);
    if (rpcErr) { setError(whError(rpcErr.message)); return; }
    toast.success("تم التحويل وتحديث الأرصدة");
    setSourceId(""); setToLocation(""); setQty("1"); setNote("");
    router.refresh();
  };

  return (
    <Page width="6xl">
      <PageHeader title="التحويلات الداخلية" icon={ArrowLeftRight} subtitle="نقل بين مواقع التخزين" />
      <PageBody>
        {canTransfer && (
          <form onSubmit={save} className="eg-card mb-6 space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="من (الرصيد)" required>
                <select value={sourceId} onChange={e => setSourceId(e.target.value)} className="eg-select">
                  <option value="">— اختار —</option>
                  {balances.map(b => (
                    <option key={b.id} value={b.id}>
                      {b.location?.code ?? "—"} · باتش {b.batch_no || "—"} · سيريال {b.serial_no || "—"} · متاح {b.qty_available}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="إلى (الموقع)" required>
                <select value={toLocation} onChange={e => setToLocation(e.target.value)} className="eg-select">
                  <option value="">— اختار —</option>
                  {locations.filter(l => l.id !== source?.location_id).map(l => <option key={l.id} value={l.id}>{l.code} — {l.name}</option>)}
                </select>
              </Field>
              <Field label="الكمية" required>
                <input type="number" min="0" max={source?.qty_available} step="any" value={qty}
                  onChange={e => setQty(e.target.value)} className="eg-input tabular-nums" />
              </Field>
              <Field label="ملاحظة">
                <input value={note} onChange={e => setNote(e.target.value)} className="eg-input" />
              </Field>
            </div>
            <FormError>{error}</FormError>
            <button type="submit" disabled={saving} className="eg-btn-primary w-full">
              {saving ? <Spinner /> : <Save className="size-4" />}
              {saving ? "جاري التحويل..." : "تنفيذ التحويل"}
            </button>
          </form>
        )}

        <h2 className="mb-2 text-sm font-semibold text-text">آخر التحويلات</h2>
        {transfers.length === 0 ? (
          <div className="eg-card"><EmptyState message="لسه مفيش تحويلات" /></div>
        ) : (
          <div className="eg-card !p-0 overflow-x-auto">
            <table className="eg-table min-w-[640px]">
              <thead><tr><th>الرقم</th><th>التاريخ</th><th>الصنف</th><th>من</th><th>إلى</th><th>الكمية</th></tr></thead>
              <tbody>
                {transfers.map(t => (
                  <tr key={t.id}>
                    <td className="font-mono text-xs">{t.doc_no}</td>
                    <td className="tabular-nums text-xs text-subtext">{new Date(t.created_at).toLocaleString("ar-EG")}</td>
                    <td>{t.item}</td>
                    <td className="font-mono text-xs">{t.from}</td>
                    <td className="font-mono text-xs">{t.to}</td>
                    <td className="tabular-nums">{t.qty} {t.unit}</td>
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
