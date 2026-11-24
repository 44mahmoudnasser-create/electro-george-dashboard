"use client";
import { itemName, itemSearchText } from "@/lib/warehouse/labels";
import { useMemo, useState } from "react";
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
import type { WhItemOpt, WhBalanceOpt } from "@/lib/warehouse/loaders";
import { ClipboardList, Plus, Save, Check, X, PackageCheck, CheckCheck } from "lucide-react";

export type WhRequest = {
  id: number; req_no: string; department: string; status: string; needed_date: string | null;
  notes: string | null; reject_reason: string | null; created_at: string; wo_number: string | null;
  lines: { id: number; item_id: number; qty_requested: number; qty_issued: number; item: { code: string; name: string; unit: string } | null }[];
};

const STATUS_LABEL: Record<string, string> = {
  SUBMITTED: "بانتظار المراجعة", APPROVED: "موافق عليه", REJECTED: "مرفوض",
  PARTIALLY_ISSUED: "صرف جزئي", ISSUED: "تم الصرف", RECEIVED: "تم الاستلام",
};

type IssueLine = { line_id: number; item_id: number; label: string; open: number; qty: string; source: string };

export default function RequestsClient({ requests, items, balances, workOrders, departments, myDepartment, isManager, canCreate, canReview, canIssue }: {
  requests: WhRequest[]; items: WhItemOpt[]; balances: WhBalanceOpt[]; workOrders: { id: number; wo_number: string }[];
  departments: string[]; myDepartment: string; isManager: boolean; canCreate: boolean; canReview: boolean; canIssue: boolean;
}) {
  const toast = useToast();
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  // ---- إنشاء طلب ----
  const [createOpen, setCreateOpen] = useState(false);
  const [dept, setDept] = useState(myDepartment);
  const [woId, setWoId] = useState("");
  const [neededDate, setNeededDate] = useState("");
  const [notes, setNotes] = useState("");
  const [rows, setRows] = useState<LineRow[]>([newLine()]);

  const openCreate = () => { setDept(myDepartment); setWoId(""); setNeededDate(""); setNotes(""); setRows([newLine()]); setError(""); setCreateOpen(true); };

  const submitCreate = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (saving) return;
    const lines = toRpcLines(rows);
    if (!dept) { setError("اختر القسم"); return; }
    if (lines.length === 0) { setError("أضِف صنفًا واحدًا على الأقل"); return; }
    setSaving(true); setError("");
    const { error: rpcErr } = await supabase.rpc("create_material_request", {
      p_department: dept, p_wo_id: woId ? Number(woId) : null,
      p_needed_date: neededDate || null, p_notes: notes.trim() || null,
      p_lines: lines.map(l => ({ item_id: l.item_id, qty: l.qty })),
    });
    setSaving(false);
    if (rpcErr) { setError(whError(rpcErr.message)); return; }
    setCreateOpen(false);
    toast.success("تم إرسال طلب الصرف");
    router.refresh();
  };

  // ---- مراجعة ----
  const review = async (r: WhRequest, approve: boolean, reason?: string) => {
    if (saving) return;
    setSaving(true);
    const { error: rpcErr } = await supabase.rpc("review_material_request", {
      p_request_id: r.id, p_approve: approve, p_reason: reason ?? null,
    });
    setSaving(false);
    if (rpcErr) { toast.error(whError(rpcErr.message)); return; }
    setRejectFor(null); setRejectReason("");
    toast.success(approve ? "تمت الموافقة على الطلب" : "تم رفض الطلب");
    router.refresh();
  };
  const [rejectFor, setRejectFor] = useState<WhRequest | null>(null);
  const [rejectReason, setRejectReason] = useState("");

  // ---- صرف ----
  const [issueFor, setIssueFor] = useState<WhRequest | null>(null);
  const [issueLines, setIssueLines] = useState<IssueLine[]>([]);

  const openIssue = (r: WhRequest) => {
    setError("");
    setIssueLines(
      r.lines
        .filter(l => l.qty_issued < l.qty_requested)
        .map(l => ({
          line_id: l.id, item_id: l.item_id,
          label: `${l.item?.code ?? ""} — ${itemName(l.item)}`,
          open: l.qty_requested - l.qty_issued,
          qty: String(l.qty_requested - l.qty_issued),
          source: "",
        })),
    );
    setIssueFor(r);
  };

  const sourcesFor = (itemId: number) => balances.filter(b => b.item_id === itemId);
  const sourceLabel = (b: WhBalanceOpt) =>
    `${b.location?.code ?? "—"} · الدفعة ${b.batch_no || "—"} · الرقم التسلسلي ${b.serial_no || "—"} · المتاح ${b.qty_available}`;

  const submitIssue = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!issueFor || saving) return;
    const payload = issueLines
      .filter(l => Number(l.qty) > 0)
      .map(l => {
        const src = balances.find(b => String(b.id) === l.source);
        return { line_id: l.line_id, location_id: src?.location_id ?? null, qty: Number(l.qty), batch: src?.batch_no ?? "", serial: src?.serial_no ?? "", _ok: !!src };
      });
    if (payload.length === 0) { setError("حدّد كمية للصرف"); return; }
    if (payload.some(p => !p._ok)) { setError("اختر مصدر الصرف لكل بند له كمية"); return; }
    setSaving(true); setError("");
    const { error: rpcErr } = await supabase.rpc("issue_material_request", {
      p_request_id: issueFor.id, p_note: null,
      p_lines: payload.map(({ _ok, ...rest }) => rest),
    });
    setSaving(false);
    if (rpcErr) { setError(whError(rpcErr.message)); return; }
    setIssueFor(null);
    toast.success("تم تسجيل الصرف وتحديث الأرصدة");
    router.refresh();
  };

  // ---- تأكيد الاستلام ----
  const confirmReceived = async (r: WhRequest) => {
    if (saving) return;
    setSaving(true);
    const { error: rpcErr } = await supabase.rpc("confirm_request_received", { p_request_id: r.id });
    setSaving(false);
    if (rpcErr) { toast.error(whError(rpcErr.message)); return; }
    toast.success("تم تأكيد استلام الطلب");
    router.refresh();
  };

  const visible = useMemo(() => requests, [requests]);

  return (
    <Page width="6xl">
      <PageHeader
        title="طلبات الصرف"
        icon={ClipboardList}
        subtitle={<span className="tabular-nums">{requests.length} طلب</span>}
        actions={canCreate ? (
          <button type="button" onClick={openCreate} className="eg-btn-primary eg-btn-sm">
            <Plus className="size-3.5" />طلب صرف جديد
          </button>
        ) : undefined}
      />
      <PageBody>
        {visible.length === 0 ? (
          <div className="eg-card"><EmptyState icon={ClipboardList} message="لا توجد طلبات صرف بعد" /></div>
        ) : (
          <div className="eg-card !p-0 overflow-x-auto">
            <table className="eg-table min-w-[820px]">
              <thead>
                <tr>
                  <th>الرقم</th><th>القسم</th><th>أمر الشغل</th><th>البنود</th><th>الحالة</th><th>التاريخ</th><th className="w-56">إجراءات</th>
                </tr>
              </thead>
              <tbody>
                {visible.map(r => {
                  const canConfirm = r.status === "ISSUED" && (isManager || r.department.toLowerCase() === myDepartment.toLowerCase());
                  return (
                    <tr key={r.id}>
                      <td className="font-mono text-xs">{r.req_no}</td>
                      <td>{r.department}</td>
                      <td className="font-mono text-xs">{r.wo_number ?? "—"}</td>
                      <td className="text-xs">
                        {r.lines.map(l => (
                          <div key={l.id} className="whitespace-nowrap">
                            {itemName(l.item)} — {l.qty_requested} {l.item?.unit}
                            <span className="font-mono text-subtext"> ({l.item?.code})</span>
                          </div>
                        ))}
                      </td>
                      <td>
                        <Badge label={STATUS_LABEL[r.status] ?? r.status}
                          tone={r.status === "REJECTED" ? "neutral" : "accent"} dot={false} />
                        {r.reject_reason && <div className="mt-1 text-xs text-danger">{r.reject_reason}</div>}
                      </td>
                      <td className="tabular-nums text-xs text-subtext">{new Date(r.created_at).toLocaleDateString("ar-EG")}</td>
                      <td>
                        <div className="flex flex-wrap gap-1">
                          {canReview && r.status === "SUBMITTED" && (
                            <>
                              <button type="button" onClick={() => review(r, true)} disabled={saving} className="eg-btn-success eg-btn-xs">
                                <Check className="size-3" />موافقة
                              </button>
                              <button type="button" onClick={() => { setRejectFor(r); setRejectReason(""); }} className="eg-btn-danger-soft eg-btn-xs">
                                <X className="size-3" />رفض
                              </button>
                            </>
                          )}
                          {canIssue && (r.status === "APPROVED" || r.status === "PARTIALLY_ISSUED") && (
                            <button type="button" onClick={() => openIssue(r)} className="eg-btn-primary eg-btn-xs">
                              <PackageCheck className="size-3" />صرف
                            </button>
                          )}
                          {canConfirm && (
                            <button type="button" onClick={() => confirmReceived(r)} disabled={saving} className="eg-btn-ghost eg-btn-xs">
                              <CheckCheck className="size-3" />تأكيد الاستلام
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </PageBody>

      {/* إنشاء طلب */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="طلب صرف جديد">
        <form onSubmit={submitCreate} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Field label="القسم" required>
              {isManager ? (
                <select value={dept} onChange={e => setDept(e.target.value)} className="eg-select">
                  {Array.from(new Set([myDepartment, ...departments].filter(Boolean))).map(d => <option key={d} value={d}>{d}</option>)}
                </select>
              ) : (
                <input value={dept} disabled className="eg-input" />
              )}
            </Field>
            <Field label="أمر الشغل (المشروع)">
              <select value={woId} onChange={e => setWoId(e.target.value)} className="eg-select">
                <option value="">— بدون —</option>
                {workOrders.map(w => <option key={w.id} value={w.id}>{w.wo_number}</option>)}
              </select>
            </Field>
            <Field label="تاريخ الاحتياج">
              <input type="date" value={neededDate} onChange={e => setNeededDate(e.target.value)} className="eg-input" />
            </Field>
          </div>
          <Field label="ملاحظات">
            <input value={notes} onChange={e => setNotes(e.target.value)} className="eg-input" />
          </Field>
          <LinesEditor items={items} rows={rows} onChange={setRows} showBatchSerial={false} />
          <FormError>{error}</FormError>
          <button type="submit" disabled={saving} className="eg-btn-primary w-full">
            {saving ? <Spinner /> : <Save className="size-4" />}
            {saving ? "جارٍ الإرسال..." : "إرسال الطلب"}
          </button>
        </form>
      </Modal>

      {/* رفض */}
      <Modal open={!!rejectFor} onClose={() => setRejectFor(null)} title="رفض الطلب">
        <form onSubmit={e => { e.preventDefault(); if (rejectFor) review(rejectFor, false, rejectReason.trim()); }} className="space-y-4">
          <Field label="سبب الرفض" required>
            <input value={rejectReason} onChange={e => setRejectReason(e.target.value)} className="eg-input" autoFocus />
          </Field>
          <button type="submit" disabled={saving || !rejectReason.trim()} className="eg-btn-danger w-full">تأكيد الرفض</button>
        </form>
      </Modal>

      {/* صرف */}
      <Modal open={!!issueFor} onClose={() => setIssueFor(null)} title={`صرف — ${issueFor?.req_no ?? ""}`}>
        <form onSubmit={submitIssue} className="space-y-4">
          {issueLines.length === 0 ? (
            <p className="text-sm text-subtext">لا توجد بنود مفتوحة في هذا الطلب.</p>
          ) : issueLines.map((l, idx) => (
            <div key={l.line_id} className="grid grid-cols-1 gap-2 rounded-lg border border-border/70 bg-card2/40 p-3 sm:grid-cols-3">
              <div className="text-sm text-text sm:col-span-3">{l.label} <span className="text-xs text-subtext">(المتبقي {l.open})</span></div>
              <Field label="المصدر (موقع / الدفعة / الرقم التسلسلي)" required className="sm:col-span-2">
                <select value={l.source} onChange={e => setIssueLines(prev => prev.map((x, i) => i === idx ? { ...x, source: e.target.value } : x))} className="eg-select">
                  <option value="">— اختر —</option>
                  {sourcesFor(l.item_id).map(b => <option key={b.id} value={b.id}>{sourceLabel(b)}</option>)}
                </select>
              </Field>
              <Field label="الكمية">
                <input type="number" min="0" max={l.open} step="any" value={l.qty}
                  onChange={e => setIssueLines(prev => prev.map((x, i) => i === idx ? { ...x, qty: e.target.value } : x))}
                  className="eg-input tabular-nums" />
              </Field>
            </div>
          ))}
          <FormError>{error}</FormError>
          {issueLines.length > 0 && (
            <button type="submit" disabled={saving} className="eg-btn-primary w-full">
              {saving ? <Spinner /> : <PackageCheck className="size-4" />}
              {saving ? "جارٍ الصرف..." : "تسجيل الصرف"}
            </button>
          )}
        </form>
      </Modal>
    </Page>
  );
}
