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
import { Boxes, Plus, Save, Pencil, Search } from "lucide-react";

export type WhItem = {
  id: number;
  code: string;
  name: string;
  unit: string;
  category: string | null;
  min_qty: number;
  track_batch: boolean;
  track_serial: boolean;
  status: "ACTIVE" | "INACTIVE";
};

// وحدات القياس الأساسية — هتتوسع مع استيراد قايمة الأصناف
const UNITS = ["عدد", "كيلو", "متر", "لتر", "علبة", "لفة", "متر مربع"];
const CODE_RE = /^[A-Z0-9][A-Z0-9-_.]{1,29}$/;

type Form = {
  id: number | null; code: string; name: string; unit: string; category: string;
  min_qty: string; track_batch: boolean; track_serial: boolean; status: WhItem["status"];
};
const emptyForm = (): Form => ({
  id: null, code: "", name: "", unit: "عدد", category: "", min_qty: "0",
  track_batch: false, track_serial: false, status: "ACTIVE",
});

export default function ItemsClient({ initialItems, canManage }: { initialItems: WhItem[]; canManage: boolean }) {
  const toast = useToast();
  const [items, setItems] = useState<WhItem[]>(initialItems);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<Form>(emptyForm());
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return items;
    return items.filter(it => it.code.toLowerCase().includes(s) || it.name.toLowerCase().includes(s));
  }, [items, q]);

  const openNew = () => { setForm(emptyForm()); setError(""); setOpen(true); };
  const openEdit = (it: WhItem) => {
    setForm({
      id: it.id, code: it.code, name: it.name, unit: it.unit, category: it.category ?? "",
      min_qty: String(it.min_qty), track_batch: it.track_batch, track_serial: it.track_serial, status: it.status,
    });
    setError(""); setOpen(true);
  };

  const validate = (): string => {
    const code = form.code.trim().toUpperCase();
    if (!CODE_RE.test(code)) return "الكود لازم يكون حروف إنجليزية وأرقام (من 2 لـ 30 حرف، من غير مسافات)";
    if (items.some(it => it.code === code && it.id !== form.id)) return "الكود ده مستخدم قبل كده";
    if (!form.name.trim()) return "اسم الصنف مطلوب";
    if (!UNITS.includes(form.unit)) return "اختار وحدة القياس";
    if (!(Number(form.min_qty) >= 0)) return "الحد الأدنى لازم يكون صفر أو أكبر";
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
      unit: form.unit,
      category: form.category.trim() || null,
      min_qty: Number(form.min_qty) || 0,
      track_batch: form.track_batch,
      track_serial: form.track_serial,
      status: form.status,
    };
    const req = form.id
      ? supabase.from("wh_items").update(payload).eq("id", form.id).select("*").single()
      : supabase.from("wh_items").insert(payload).select("*").single();
    const { data, error: dbErr } = await req;
    setSaving(false);
    if (dbErr) { setError(dbErr.message); return; }
    const saved = data as WhItem;
    setItems(prev => form.id
      ? prev.map(it => (it.id === saved.id ? saved : it))
      : [...prev, saved].sort((a, b) => a.code.localeCompare(b.code)));
    setOpen(false);
    toast.success(form.id ? "تم حفظ الصنف" : "تمت إضافة الصنف");
  };

  return (
    <Page width="6xl">
      <PageHeader
        title="أصناف المخزن"
        icon={Boxes}
        subtitle={<span className="tabular-nums">{items.length} صنف</span>}
        actions={canManage ? (
          <button type="button" onClick={openNew} className="eg-btn-primary eg-btn-sm">
            <Plus className="size-3.5" />صنف جديد
          </button>
        ) : undefined}
      />
      <PageBody>
        <div className="mb-3 flex items-center gap-2">
          <div className="relative w-full max-w-xs">
            <Search aria-hidden className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
            <input value={q} onChange={e => setQ(e.target.value)} placeholder="بحث بالكود أو الاسم"
              className="eg-input pr-9" />
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="eg-card">
            <EmptyState icon={Boxes} message={items.length ? "مفيش نتايج" : "لسه مفيش أصناف"}
              description={items.length ? undefined : "الأصناف هتتستورد لاحقاً، وممكن تضيف صنف يدوياً دلوقتي."} />
          </div>
        ) : (
          <div className="eg-card !p-0 overflow-x-auto">
            <table className="eg-table min-w-[640px]">
              <thead>
                <tr>
                  <th className="w-32">الكود</th><th>الاسم</th><th className="w-28">الوحدة</th>
                  <th className="w-28">الحد الأدنى</th><th className="w-40">تتبع</th><th className="w-24">الحالة</th>
                  {canManage && <th className="w-16"><span className="sr-only">إجراءات</span></th>}
                </tr>
              </thead>
              <tbody>
                {filtered.map(it => (
                  <tr key={it.id}>
                    <td className="font-mono text-xs">{it.code}</td>
                    <td>{it.name}{it.category && <span className="mr-2 text-xs text-subtext">({it.category})</span>}</td>
                    <td>{it.unit}</td>
                    <td className="tabular-nums">{Number(it.min_qty)}</td>
                    <td className="space-x-1 space-x-reverse text-xs">
                      {it.track_batch && <Badge label="باتش" tone="neutral" dot={false} />}
                      {it.track_serial && <Badge label="سيريال" tone="neutral" dot={false} />}
                      {!it.track_batch && !it.track_serial && <span className="text-subtext">—</span>}
                    </td>
                    <td><Badge label={it.status === "ACTIVE" ? "نشط" : "موقوف"} tone={it.status === "ACTIVE" ? "accent" : "neutral"} dot={false} /></td>
                    {canManage && (
                      <td>
                        <button type="button" onClick={() => openEdit(it)} className="eg-icon-btn" aria-label={`تعديل ${it.code}`}>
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

      <Modal open={open} onClose={() => setOpen(false)} title={form.id ? "تعديل صنف" : "صنف جديد"}>
        <form onSubmit={save} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="الكود" required>
              <input value={form.code} onChange={e => setForm(f => ({ ...f, code: e.target.value.toUpperCase() }))}
                className="eg-input font-mono" dir="ltr" autoFocus />
            </Field>
            <Field label="الاسم" required>
              <input value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} className="eg-input" />
            </Field>
            <Field label="وحدة القياس" required>
              <select value={form.unit} onChange={e => setForm(f => ({ ...f, unit: e.target.value }))} className="eg-select">
                {UNITS.map(u => <option key={u} value={u}>{u}</option>)}
              </select>
            </Field>
            <Field label="التصنيف (اختياري)">
              <input value={form.category} onChange={e => setForm(f => ({ ...f, category: e.target.value }))} className="eg-input" />
            </Field>
            <Field label="الحد الأدنى للمخزون">
              <input type="number" min="0" step="any" value={form.min_qty}
                onChange={e => setForm(f => ({ ...f, min_qty: e.target.value }))} className="eg-input tabular-nums" />
            </Field>
            <Field label="الحالة">
              <select value={form.status} onChange={e => setForm(f => ({ ...f, status: e.target.value as WhItem["status"] }))} className="eg-select">
                <option value="ACTIVE">نشط</option>
                <option value="INACTIVE">موقوف</option>
              </select>
            </Field>
          </div>
          <div className="flex flex-wrap gap-4 text-sm text-text">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={form.track_batch} onChange={e => setForm(f => ({ ...f, track_batch: e.target.checked }))} />
              تتبع باتش
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={form.track_serial} onChange={e => setForm(f => ({ ...f, track_serial: e.target.checked }))} />
              تتبع سيريال
            </label>
          </div>
          <FormError>{error}</FormError>
          <button type="submit" disabled={saving} className="eg-btn-primary w-full">
            {saving ? <Spinner /> : <Save className="size-4" />}
            {saving ? "جاري الحفظ..." : "حفظ"}
          </button>
        </form>
      </Modal>
    </Page>
  );
}
