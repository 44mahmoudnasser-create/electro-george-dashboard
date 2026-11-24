"use client";
import { useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import Modal from "@/components/ui/Modal";
import Field, { FormError } from "@/components/ui/Field";
import Badge from "@/components/ui/Badge";
import EmptyState from "@/components/ui/EmptyState";
import Spinner from "@/components/ui/Spinner";
import { Page, PageHeader, PageBody } from "@/components/ui/Page";
import { useToast } from "@/components/ui/Toast";
import { cn } from "@/lib/utils";
import { MapPin, Plus, Save, Pencil } from "lucide-react";

export type WhLocation = {
  id: number;
  code: string;
  name: string;
  level: "STORAGE" | "QUARANTINE";
  status: "ACTIVE" | "INACTIVE" | "FULL";
  capacity: number | null;
};

const STATUS_LABEL: Record<WhLocation["status"], string> = { ACTIVE: "نشط", INACTIVE: "موقوف", FULL: "ممتلئ" };
const CODE_RE = /^[A-Z0-9-]{2,20}$/;

type Form = { id: number | null; code: string; name: string; isQuarantine: boolean; status: WhLocation["status"]; capacity: string };
const emptyForm = (): Form => ({ id: null, code: "", name: "", isQuarantine: false, status: "ACTIVE", capacity: "" });

export default function LocationsClient({ initialLocations, canManage }: {
  initialLocations: WhLocation[]; canManage: boolean;
}) {
  const toast = useToast();
  const [locations, setLocations] = useState<WhLocation[]>(initialLocations);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<Form>(emptyForm());
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const sorted = useMemo(() => [...locations].sort((a, b) => a.code.localeCompare(b.code)), [locations]);

  const openNew = () => { setForm(emptyForm()); setError(""); setOpen(true); };
  const openEdit = (l: WhLocation) => {
    setForm({
      id: l.id, code: l.code, name: l.name, isQuarantine: l.level === "QUARANTINE",
      status: l.status, capacity: l.capacity ? String(l.capacity) : "",
    });
    setError(""); setOpen(true);
  };

  const validate = (): string => {
    const code = form.code.trim().toUpperCase();
    if (!CODE_RE.test(code)) return "يجب أن يتكون الكود من حروف إنجليزية كبيرة وأرقام و- (من 2 إلى 20 حرفًا)";
    if (locations.some(l => l.code === code && l.id !== form.id)) return "هذا الكود مستخدم مسبقًا";
    if (!form.name.trim()) return "اسم المكان مطلوب";
    if (form.capacity && !(Number(form.capacity) > 0)) return "يجب أن تكون السعة رقمًا أكبر من صفر";
    return "";
  };

  const save = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (saving) return;
    const msg = validate();
    if (msg) { setError(msg); return; }
    setSaving(true); setError("");
    const payload = {
      code: form.code.trim().toUpperCase(),
      name: form.name.trim(),
      level: form.isQuarantine ? "QUARANTINE" : "STORAGE",
      status: form.status,
      capacity: form.capacity ? Number(form.capacity) : null,
    };
    const req = form.id
      ? supabase.from("wh_locations").update(payload).eq("id", form.id).select("id, code, name, level, status, capacity").single()
      : supabase.from("wh_locations").insert(payload).select("id, code, name, level, status, capacity").single();
    const { data, error: dbErr } = await req;
    setSaving(false);
    if (dbErr) { setError(dbErr.message); return; }
    const saved = data as WhLocation;
    setLocations(prev => form.id
      ? prev.map(l => (l.id === saved.id ? saved : l))
      : [...prev, saved]);
    setOpen(false);
    toast.success(form.id ? "تم حفظ المكان" : "تمت إضافة المكان");
  };

  return (
    <Page width="6xl">
      <PageHeader
        title="أماكن التخزين"
        icon={MapPin}
        subtitle={<span className="tabular-nums">{locations.length} مكان</span>}
        actions={canManage ? (
          <button type="button" onClick={openNew} className="eg-btn-primary eg-btn-sm">
            <Plus className="size-3.5" />مكان جديد
          </button>
        ) : undefined}
      />
      <PageBody>
        {sorted.length === 0 ? (
          <div className="eg-card">
            <EmptyState icon={MapPin} message="لا توجد أماكن بعد" description="لكل مكان كود يُعبِّر عنه، مثل A-R1-S2-B3." />
          </div>
        ) : (
          <div className="eg-card !p-0 overflow-x-auto">
            <table className="eg-table min-w-[520px]">
              <thead>
                <tr>
                  <th className="w-40">الكود</th><th>الاسم</th><th className="w-36">النوع</th>
                  <th className="w-24">السعة</th><th className="w-28">الحالة</th>
                  {canManage && <th className="w-16"><span className="sr-only">إجراءات</span></th>}
                </tr>
              </thead>
              <tbody>
                {sorted.map(l => (
                  <tr key={l.id}>
                    <td className="font-mono text-xs">{l.code}</td>
                    <td>{l.name}</td>
                    <td>
                      {l.level === "QUARANTINE"
                        ? <Badge label="حجر مرتجعات" tone="warning" dot={false} />
                        : <span className="text-subtext">مكان تخزين</span>}
                    </td>
                    <td className="tabular-nums">{l.capacity ?? "—"}</td>
                    <td>
                      <Badge label={STATUS_LABEL[l.status]} tone={l.status === "ACTIVE" ? "accent" : "neutral"} dot={false} />
                    </td>
                    {canManage && (
                      <td>
                        <button type="button" onClick={() => openEdit(l)} className="eg-icon-btn" aria-label={`تعديل ${l.code}`}>
                          <Pencil className="size-3.5" />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </PageBody>

      <Modal open={open} onClose={() => setOpen(false)} title={form.id ? "تعديل مكان" : "مكان جديد"}>
        <form onSubmit={save} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="الكود" required>
              <input value={form.code} onChange={e => setForm(f => ({ ...f, code: e.target.value.toUpperCase() }))}
                placeholder="مثال: A-R1-S2-B3" className="eg-input font-mono" dir="ltr" autoFocus />
            </Field>
            <Field label="الاسم" required>
              <input value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} className="eg-input" />
            </Field>
            <Field label="الحالة">
              <select value={form.status} onChange={e => setForm(f => ({ ...f, status: e.target.value as WhLocation["status"] }))} className="eg-select">
                {(Object.keys(STATUS_LABEL) as WhLocation["status"][]).map(s => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
              </select>
            </Field>
            <Field label="السعة (اختياري)">
              <input type="number" min="0" step="any" value={form.capacity}
                onChange={e => setForm(f => ({ ...f, capacity: e.target.value }))} className="eg-input tabular-nums" />
            </Field>
          </div>
          <label className="flex items-center gap-2 text-sm text-text">
            <input type="checkbox" checked={form.isQuarantine} onChange={e => setForm(f => ({ ...f, isQuarantine: e.target.checked }))} />
            هذا حجر مرتجعات (تُسجَّل فيه المرتجعات قبل التحقق منها)
          </label>
          <FormError>{error}</FormError>
          <button type="submit" disabled={saving} className={cn("eg-btn-primary w-full")}>
            {saving ? <Spinner /> : <Save className="size-4" />}
            {saving ? "جارٍ الحفظ..." : "حفظ"}
          </button>
        </form>
      </Modal>
    </Page>
  );
}
