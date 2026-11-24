"use client";
import { itemName, itemSearchText } from "@/lib/warehouse/labels";
import { useMemo, useState } from "react";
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
  const [fromLocation, setFromLocation] = useState("");
  const [toLocation, setToLocation] = useState("");
  const [qtys, setQtys] = useState<Record<number, string>>({});
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  // المواقع اللي فيها أرصدة متاحة بس
  const fromOptions = useMemo(() => {
    const ids = new Set(balances.map(b => b.location_id));
    return locations.filter(l => ids.has(l.id));
  }, [balances, locations]);

  // أرصدة الموقع المختار
  const lines = useMemo(
    () => balances.filter(b => String(b.location_id) === fromLocation),
    [balances, fromLocation],
  );

  const selected = lines
    .map(b => ({ b, qty: Number(qtys[b.id] ?? 0) }))
    .filter(x => x.qty > 0);

  const setQty = (id: number, value: string) => setQtys(prev => ({ ...prev, [id]: value }));

  const save = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (saving) return;
    if (!fromLocation) { setError("اختر الموقع الذي سيُنقل منه"); return; }
    if (selected.length === 0) { setError("حدّد بندًا واحدًا على الأقل وكميته"); return; }
    if (selected.some(x => x.qty > x.b.qty_available)) { setError("توجد كمية أكبر من المتاح في الموقع"); return; }
    if (!toLocation) { setError("اختر موقع الوصول"); return; }

    setSaving(true); setError("");
    let done = 0;
    for (const { b, qty } of selected) {
      const { error: rpcErr } = await supabase.rpc("post_transfer", {
        p_item_id: b.item_id,
        p_from: b.location_id,
        p_to: Number(toLocation),
        p_qty: qty,
        p_batch: b.batch_no,
        p_serial: b.serial_no,
        p_note: note.trim() || null,
      });
      if (rpcErr) {
        setSaving(false);
        setError(`${whError(rpcErr.message)} — نُقل ${done} بند قبل هذا الخطأ`);
        router.refresh();
        return;
      }
      done++;
    }
    setSaving(false);
    toast.success(`تم تحويل ${done} بند`);
    setFromLocation(""); setToLocation(""); setQtys({}); setNote("");
    router.refresh();
  };

  return (
    <Page width="6xl">
      <PageHeader title="التحويلات الداخلية" icon={ArrowLeftRight} subtitle="نقل بنود من موقع إلى موقع آخر" />
      <PageBody>
        {canTransfer && (
          <form onSubmit={save} className="eg-card mb-6 space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="من موقع" required>
                <select value={fromLocation} onChange={e => { setFromLocation(e.target.value); setQtys({}); }} className="eg-select">
                  <option value="">— اختر الموقع —</option>
                  {fromOptions.map(l => <option key={l.id} value={l.id}>{l.code} — {l.name}</option>)}
                </select>
              </Field>
              <Field label="إلى موقع" required>
                <select value={toLocation} onChange={e => setToLocation(e.target.value)} className="eg-select">
                  <option value="">— اختر —</option>
                  {locations.filter(l => String(l.id) !== fromLocation).map(l => <option key={l.id} value={l.id}>{l.code} — {l.name}</option>)}
                </select>
              </Field>
            </div>

            {fromLocation && (
              lines.length === 0 ? (
                <EmptyState compact message="لا توجد أرصدة متاحة في هذا الموقع" />
              ) : (
                <div className="overflow-x-auto rounded-lg border border-border/70">
                  <table className="eg-table min-w-[620px]">
                    <thead>
                      <tr><th>الصنف</th><th>الدفعة</th><th>الرقم التسلسلي</th><th className="w-24">المتاح</th><th className="w-32">الكمية المحولة</th></tr>
                    </thead>
                    <tbody>
                      {lines.map(b => (
                        <tr key={b.id}>
                          <td>{b.item ? `${b.item.code} — ${itemName(b.item)} (${b.item.unit})` : "—"}</td>
                          <td className="font-mono text-xs">{b.batch_no || "—"}</td>
                          <td className="font-mono text-xs">{b.serial_no || "—"}</td>
                          <td className="tabular-nums">{b.qty_available}</td>
                          <td>
                            <input type="number" min="0" max={b.qty_available} step="any"
                              value={qtys[b.id] ?? ""} placeholder="0"
                              onChange={e => setQty(b.id, e.target.value)}
                              className="eg-input tabular-nums" aria-label={`كمية ${b.item?.code ?? ""}`} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )
            )}

            <Field label="ملاحظة">
              <input value={note} onChange={e => setNote(e.target.value)} className="eg-input" />
            </Field>
            <FormError>{error}</FormError>
            <button type="submit" disabled={saving || selected.length === 0} className="eg-btn-primary w-full">
              {saving ? <Spinner /> : <Save className="size-4" />}
              {saving ? "جارٍ التحويل..." : `تنفيذ التحويل (${selected.length} بند)`}
            </button>
          </form>
        )}

        <h2 className="mb-2 text-sm font-semibold text-text">آخر التحويلات</h2>
        {transfers.length === 0 ? (
          <div className="eg-card"><EmptyState message="لا توجد تحويلات بعد" /></div>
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
