"use client";
import { itemName, itemSearchText } from "@/lib/warehouse/labels";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import Modal from "@/components/ui/Modal";
import Field, { FormError } from "@/components/ui/Field";
import Badge from "@/components/ui/Badge";
import EmptyState from "@/components/ui/EmptyState";
import Spinner from "@/components/ui/Spinner";
import { Page, PageHeader, PageBody } from "@/components/ui/Page";
import { useToast } from "@/components/ui/Toast";
import LinesEditor, { newLine, toRpcLines, type LineRow } from "@/components/warehouse/LinesEditor";
import { whError } from "@/lib/warehouse/errors";
import type { WhItemOpt, WhLocOpt } from "@/lib/warehouse/loaders";
import { Undo2, Plus, Save, ShieldCheck } from "lucide-react";

export type WhReturn = {
  id: number; doc_no: string; department: string; created_at: string; note: string | null;
  lines: { id: number; qty: number; qty_verified: number; batch_no: string; serial_no: string;
    item: { code: string; name: string; unit: string } | null }[];
};

export default function ReturnsClient({ items, locations, returns, departments, myDepartment, isManager, canCreate, canVerify }: {
  items: WhItemOpt[]; locations: WhLocOpt[]; returns: WhReturn[]; departments: string[];
  myDepartment: string; isManager: boolean; canCreate: boolean; canVerify: boolean;
}) {
  const toast = useToast();
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  // ---- إنشاء مرتجع ----
  const [createOpen, setCreateOpen] = useState(false);
  const [dept, setDept] = useState(myDepartment);
  const [note, setNote] = useState("");
  const [rows, setRows] = useState<LineRow[]>([newLine()]);

  const openCreate = () => { setDept(myDepartment); setNote(""); setRows([newLine()]); setError(""); setCreateOpen(true); };

  const submitCreate = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (saving) return;
    const lines = toRpcLines(rows);
    if (lines.length === 0) { setError("أضِف صنفًا واحدًا على الأقل"); return; }
    setSaving(true); setError("");
    const { error: rpcErr } = await supabase.rpc("create_internal_return", {
      p_department: dept, p_note: note.trim() || null, p_lines: lines,
    });
    setSaving(false);
    if (rpcErr) { setError(whError(rpcErr.message)); return; }
    setCreateOpen(false);
    toast.success("تم تسجيل المرتجع في حجر المرتجعات");
    router.refresh();
  };

  // ---- التحقق ----
  const [verifyFor, setVerifyFor] = useState<WhReturn | null>(null);
  const [toLocation, setToLocation] = useState("");
  const [okQty, setOkQty] = useState<Record<number, string>>({});

  const openVerify = (r: WhReturn) => {
    setError(""); setToLocation("");
    setOkQty(Object.fromEntries(r.lines.map(l => [l.id, String(l.qty - l.qty_verified)])));
    setVerifyFor(r);
  };

  const submitVerify = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!verifyFor || saving) return;
    if (!toLocation) { setError("اختر موقع التخزين الذي سيُنقل إليه المقبول"); return; }
    const lines = verifyFor.lines
      .map(l => ({ line_id: l.id, qty_ok: Number(okQty[l.id] ?? 0) }))
      .filter(l => l.qty_ok > 0);
    if (lines.length === 0) { setError("حدد كمية مقبولة لواحد على الأقل"); return; }
    setSaving(true); setError("");
    const { error: rpcErr } = await supabase.rpc("verify_internal_return", {
      p_document_id: verifyFor.id, p_to_location: Number(toLocation), p_lines: lines,
    });
    setSaving(false);
    if (rpcErr) { setError(whError(rpcErr.message)); return; }
    setVerifyFor(null);
    toast.success("تم التحقق ونقل المقبول للتخزين");
    router.refresh();
  };

  return (
    <Page width="6xl">
      <PageHeader
        title="المرتجعات"
        icon={Undo2}
        subtitle="تُسجَّل المرتجعات في حجر المرتجعات إلى حين التحقق منها"
        actions={canCreate ? (
          <button type="button" onClick={openCreate} className="eg-btn-primary eg-btn-sm">
            <Plus className="size-3.5" />مرتجع جديد
          </button>
        ) : undefined}
      />
      <PageBody>
        {returns.length === 0 ? (
          <div className="eg-card"><EmptyState icon={Undo2} message="لا توجد مرتجعات بعد" /></div>
        ) : (
          <div className="eg-card !p-0 overflow-x-auto">
            <table className="eg-table min-w-[760px]">
              <thead><tr><th>الرقم</th><th>القسم</th><th>التاريخ</th><th>البنود</th><th>الحالة</th><th className="w-28">إجراءات</th></tr></thead>
              <tbody>
                {returns.map(r => {
                  const pending = r.lines.reduce((a, l) => a + (l.qty - l.qty_verified), 0);
                  return (
                    <tr key={r.id}>
                      <td className="font-mono text-xs">{r.doc_no}</td>
                      <td>{r.department}</td>
                      <td className="tabular-nums text-xs text-subtext">{new Date(r.created_at).toLocaleDateString("ar-EG")}</td>
                      <td className="text-xs">
                        {r.lines.map(l => (
                          <div key={l.id}>{l.item?.code} — {l.qty_verified}/{l.qty} {l.item?.unit}</div>
                        ))}
                      </td>
                      <td>
                        <Badge label={pending > 0 ? "بانتظار التحقق" : "تم التحقق"} tone={pending > 0 ? "warning" : "accent"} dot={false} />
                      </td>
                      <td>
                        {canVerify && pending > 0 && (
                          <button type="button" onClick={() => openVerify(r)} className="eg-btn-primary eg-btn-xs">
                            <ShieldCheck className="size-3" />تحقق
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </PageBody>

      {/* مرتجع جديد */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="مرتجع جديد">
        <form onSubmit={submitCreate} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="القسم" required>
              {isManager ? (
                <select value={dept} onChange={e => setDept(e.target.value)} className="eg-select">
                  {Array.from(new Set([myDepartment, ...departments].filter(Boolean))).map(d => <option key={d} value={d}>{d}</option>)}
                </select>
              ) : (
                <input value={dept} disabled className="eg-input" />
              )}
            </Field>
            <Field label="ملاحظة">
              <input value={note} onChange={e => setNote(e.target.value)} className="eg-input" />
            </Field>
          </div>
          <LinesEditor items={items} rows={rows} onChange={setRows} />
          <FormError>{error}</FormError>
          <button type="submit" disabled={saving} className="eg-btn-primary w-full">
            {saving ? <Spinner /> : <Save className="size-4" />}
            {saving ? "جارٍ الحفظ..." : "تسجيل المرتجع"}
          </button>
        </form>
      </Modal>

      {/* التحقق */}
      <Modal open={!!verifyFor} onClose={() => setVerifyFor(null)} title={`التحقق — ${verifyFor?.doc_no ?? ""}`}>
        <form onSubmit={submitVerify} className="space-y-4">
          {verifyFor?.lines.filter(l => l.qty - l.qty_verified > 0).map(l => (
            <div key={l.id} className="grid grid-cols-1 gap-2 rounded-lg border border-border/70 bg-card2/40 p-3 sm:grid-cols-3">
              <div className="text-sm text-text sm:col-span-2">
                {l.item?.code} — {itemName(l.item)}
                <span className="text-xs text-subtext"> (المتبقي للتحقق {l.qty - l.qty_verified} {l.item?.unit})</span>
              </div>
              <Field label="المقبول">
                <input type="number" min="0" max={l.qty - l.qty_verified} step="any" value={okQty[l.id] ?? ""}
                  onChange={e => setOkQty(prev => ({ ...prev, [l.id]: e.target.value }))} className="eg-input tabular-nums" />
              </Field>
            </div>
          ))}
          <Field label="موقع التخزين للمقبول" required>
            <select value={toLocation} onChange={e => setToLocation(e.target.value)} className="eg-select">
              <option value="">— اختر —</option>
              {locations.map(l => <option key={l.id} value={l.id}>{l.code} — {l.name}</option>)}
            </select>
          </Field>
          <p className="text-xs text-subtext">تبقى الكمية غير المقبولة في حجر المرتجعات.</p>
          <FormError>{error}</FormError>
          <button type="submit" disabled={saving} className="eg-btn-primary w-full">
            {saving ? <Spinner /> : <ShieldCheck className="size-4" />}
            {saving ? "جارٍ الحفظ..." : "تأكيد التحقق"}
          </button>
        </form>
      </Modal>
    </Page>
  );
}
