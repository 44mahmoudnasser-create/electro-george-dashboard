"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Modal from "@/components/ui/Modal";
import Field, { FormError } from "@/components/ui/Field";
import Badge from "@/components/ui/Badge";
import EmptyState from "@/components/ui/EmptyState";
import Spinner from "@/components/ui/Spinner";
import { Page, PageHeader, PageBody } from "@/components/ui/Page";
import { useToast } from "@/components/ui/Toast";
import { Boxes, Plus, Save, Pencil, Search, Eye, Lock, Plus as PlusIcon } from "lucide-react";

export type WhList = { id: number; name: string };
export type WhItem = {
  id: number; code: string; name: string; name_en: string | null; part_no: string | null;
  unit: string; min_qty: number; track_batch: boolean; track_serial: boolean;
  status: "ACTIVE" | "INACTIVE"; category_id: number | null; manufacturing_id: number | null;
  category: { name: string } | null; manufacturing: { name: string } | null;
  received_at: string | null;
};

const UNITS = ["عدد", "كيلو", "متر", "لتر", "علبة", "لفة", "متر مربع"];

// تاريخ الاستلام (YYYY-MM-DD)، عمر الشراء بالأيام، والربع (Q1 2026)
const receivingDate = (iso: string | null) => (iso ? iso.slice(0, 10) : "—");
const purchaseAge = (iso: string | null) =>
  iso ? String(Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86400000))) : "—";
const quarterOf = (iso: string | null) => {
  if (!iso) return "—";
  const d = new Date(iso);
  return `Q${Math.floor(d.getUTCMonth() / 3) + 1} ${d.getUTCFullYear()}`;
};

type Form = {
  id: number | null; code: string; name: string; name_en: string; part_no: string; unit: string;
  category_id: string; manufacturing_id: string; min_qty: string; track_batch: boolean; track_serial: boolean;
  status: WhItem["status"]; unit_price: string;
};
const emptyForm = (): Form => ({
  id: null, code: "", name: "", name_en: "", part_no: "", unit: "عدد", category_id: "", manufacturing_id: "",
  min_qty: "0", track_batch: false, track_serial: false, status: "ACTIVE", unit_price: "",
});

export default function ItemsClient({ initialItems, categories, manufacturing, canManage, canViewPrices }: {
  initialItems: WhItem[]; categories: WhList[]; manufacturing: WhList[]; canManage: boolean; canViewPrices: boolean;
}) {
  const toast = useToast();
  const router = useRouter();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<Form>(emptyForm());
  const [cats, setCats] = useState<WhList[]>(categories);
  const [mans, setMans] = useState<WhList[]>(manufacturing);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  // إضافة فئة / تصنيع جديد من الشاشة
  const [addingKind, setAddingKind] = useState<"category" | "manufacturing" | null>(null);
  const [newListName, setNewListName] = useState("");

  // عرض السعر بالباسورد
  const [priceFor, setPriceFor] = useState<WhItem | null>(null);
  const [priceStep, setPriceStep] = useState<"password" | "shown">("password");
  const [pwd, setPwd] = useState("");
  const [priceValue, setPriceValue] = useState("");
  const [priceErr, setPriceErr] = useState("");
  const [priceBusy, setPriceBusy] = useState(false);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return initialItems;
    return initialItems.filter(it =>
      it.code.toLowerCase().includes(s) || it.name.toLowerCase().includes(s) ||
      (it.name_en ?? "").toLowerCase().includes(s) || (it.part_no ?? "").toLowerCase().includes(s));
  }, [initialItems, q]);

  const activeCount = useMemo(() => initialItems.filter(it => it.status === "ACTIVE").length, [initialItems]);
  const inactiveCount = initialItems.length - activeCount;

  const openNew = () => { setForm(emptyForm()); setError(""); setOpen(true); };
  const openEdit = (it: WhItem) => {
    setForm({
      id: it.id, code: it.code, name: it.name, name_en: it.name_en ?? "", part_no: it.part_no ?? "",
      unit: it.unit, category_id: it.category_id ? String(it.category_id) : "",
      manufacturing_id: it.manufacturing_id ? String(it.manufacturing_id) : "",
      min_qty: String(it.min_qty), track_batch: it.track_batch, track_serial: it.track_serial,
      status: it.status, unit_price: "",
    });
    setError(""); setOpen(true);
  };

  const addList = async () => {
    if (!addingKind || !newListName.trim()) return;
    const res = await fetch("/api/warehouse/lookups", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: addingKind, name: newListName }),
    });
    const json = await res.json();
    if (!res.ok) { toast.error(json.error ?? "تعذّر الإضافة"); return; }
    if (addingKind === "category") {
      setCats(prev => [...prev, json.item].sort((a, b) => a.name.localeCompare(b.name)));
      setForm(f => ({ ...f, category_id: String(json.item.id) }));
    } else {
      setMans(prev => [...prev, json.item].sort((a, b) => a.name.localeCompare(b.name)));
      setForm(f => ({ ...f, manufacturing_id: String(json.item.id) }));
    }
    setAddingKind(null); setNewListName("");
  };

  const save = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (saving) return;
    setSaving(true); setError("");
    const body = {
      id: form.id ?? undefined,
      code: form.code, name: form.name, name_en: form.name_en || null, part_no: form.part_no || null,
      unit: form.unit, min_qty: Number(form.min_qty) || 0, track_batch: form.track_batch, track_serial: form.track_serial,
      status: form.status,
      category_id: form.category_id ? Number(form.category_id) : null,
      manufacturing_id: form.manufacturing_id ? Number(form.manufacturing_id) : null,
      unit_price: form.unit_price.trim() === "" ? null : form.unit_price,
    };
    const res = await fetch("/api/warehouse/items", {
      method: form.id ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const json = await res.json();
    setSaving(false);
    if (!res.ok) { setError(json.error ?? "تعذّر الحفظ"); return; }
    setOpen(false);
    toast.success(form.id ? "تم حفظ الصنف" : "تمت إضافة الصنف");
    router.refresh();
  };

  const openPrice = (it: WhItem) => {
    setPriceFor(it); setPriceStep("password"); setPwd(""); setPriceValue(""); setPriceErr("");
  };

  const revealPrice = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!priceFor || priceBusy) return;
    setPriceBusy(true); setPriceErr("");
    const res = await fetch(`/api/warehouse/items/${priceFor.id}/price`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: pwd }),
    });
    const json = await res.json();
    setPriceBusy(false);
    if (!res.ok) { setPriceErr(json.error ?? "تعذّر عرض السعر"); return; }
    setPriceValue(String(json.price));
    setPriceStep("shown");
    setPwd("");
  };

  return (
    <Page width="6xl">
      <PageHeader
        title="أصناف المخزن"
        icon={Boxes}
        subtitle={<span className="tabular-nums">{initialItems.length} صنف</span>}
        actions={canManage ? (
          <button type="button" onClick={openNew} className="eg-btn-primary eg-btn-sm">
            <Plus className="size-3.5" />صنف جديد
          </button>
        ) : undefined}
      />
      <PageBody>
        <div className="mb-3 flex flex-wrap items-center gap-2 text-xs" role="status" aria-label="حالة الأصناف">
          <span className="rounded-md bg-card2 px-2.5 py-1 font-medium text-text">
            الكل <span className="tabular-nums">{initialItems.length}</span>
          </span>
          <span className="rounded-md bg-accent/15 px-2.5 py-1 font-medium text-accent">
            نشط <span className="tabular-nums">{activeCount}</span>
          </span>
          <span className="rounded-md bg-card2 px-2.5 py-1 font-medium text-subtext">
            موقوف <span className="tabular-nums">{inactiveCount}</span>
          </span>
        </div>
        <div className="mb-3 flex items-center gap-2">
          <div className="relative w-full max-w-xs">
            <Search aria-hidden className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
            <input value={q} onChange={e => setQ(e.target.value)} placeholder="بحث بالكود أو الاسم أو رقم القطعة"
              className="eg-input pr-9" />
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="eg-card">
            <EmptyState icon={Boxes} message={initialItems.length ? "لا توجد نتائج" : "لا توجد أصناف بعد"}
              description={initialItems.length ? undefined : "يمكنك إضافة صنف يدويًا الآن."} />
          </div>
        ) : (
          <div className="eg-card !p-0 overflow-x-auto">
            <table className="eg-table min-w-[900px]">
              <thead>
                <tr>
                  <th className="w-28">bazar code</th><th className="w-28">part number</th>
                  <th>Arabic description</th><th>English description</th><th className="w-24">unit</th>
                  <th className="w-32">unitPrice</th><th className="w-32">Receiving date</th>
                  <th className="w-28">Purchase Age</th><th className="w-24">Quarter</th>
                  {canManage && <th className="w-16"><span className="sr-only">إجراءات</span></th>}
                </tr>
              </thead>
              <tbody>
                {filtered.map(it => (
                  <tr key={it.id}>
                    <td className="font-mono text-xs">{it.code}</td>
                    <td className="font-mono text-xs">{it.part_no ?? "—"}</td>
                    <td>{it.name}</td>
                    <td className="text-subtext">{it.name_en ?? "—"}</td>
                    <td>{it.unit}</td>
                    <td>
                      {canViewPrices ? (
                        <button type="button" onClick={() => openPrice(it)} className="eg-icon-btn" aria-label={`عرض سعر ${it.code}`} title="عرض السعر">
                          <Eye className="size-3.5" />
                        </button>
                      ) : <span className="text-muted">••••</span>}
                    </td>
                    <td className="tabular-nums">{receivingDate(it.received_at)}</td>
                    <td className="tabular-nums">{purchaseAge(it.received_at)}</td>
                    <td className="tabular-nums">{quarterOf(it.received_at)}</td>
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

      {/* إضافة / تعديل صنف */}
      <Modal open={open} onClose={() => setOpen(false)} title={form.id ? "تعديل صنف" : "صنف جديد"}>
        <form onSubmit={save} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="كود البازار" required>
              <input value={form.code} onChange={e => setForm(f => ({ ...f, code: e.target.value.toUpperCase() }))}
                className="eg-input font-mono" dir="ltr" autoFocus />
            </Field>
            <Field label="الاسم العربي" required>
              <input value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} className="eg-input" />
            </Field>
            <Field label="الاسم الإنجليزي">
              <input value={form.name_en} onChange={e => setForm(f => ({ ...f, name_en: e.target.value }))} className="eg-input" dir="ltr" />
            </Field>
            <Field label="رقم القطعة">
              <input value={form.part_no} onChange={e => setForm(f => ({ ...f, part_no: e.target.value }))} className="eg-input" dir="ltr" />
            </Field>
            <Field label="الوحدة" required>
              <select value={form.unit} onChange={e => setForm(f => ({ ...f, unit: e.target.value }))} className="eg-select">
                {UNITS.map(u => <option key={u} value={u}>{u}</option>)}
              </select>
            </Field>
            <Field label="الفئة">
              <div className="flex gap-1">
                <select value={form.category_id} onChange={e => setForm(f => ({ ...f, category_id: e.target.value }))} className="eg-select">
                  <option value="">— بدون —</option>
                  {cats.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
                <button type="button" onClick={() => setAddingKind("category")} className="eg-icon-btn" aria-label="فئة جديدة"><PlusIcon className="size-3.5" /></button>
              </div>
            </Field>
            <Field label="التصنيع">
              <div className="flex gap-1">
                <select value={form.manufacturing_id} onChange={e => setForm(f => ({ ...f, manufacturing_id: e.target.value }))} className="eg-select">
                  <option value="">— بدون —</option>
                  {mans.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
                <button type="button" onClick={() => setAddingKind("manufacturing")} className="eg-icon-btn" aria-label="تصنيع جديد"><PlusIcon className="size-3.5" /></button>
              </div>
            </Field>
            {addingKind && (
              <Field label={addingKind === "category" ? "اسم الفئة الجديدة" : "اسم التصنيع الجديد"} className="sm:col-span-2">
                <div className="flex gap-2">
                  <input value={newListName} onChange={e => setNewListName(e.target.value)} className="eg-input" autoFocus />
                  <button type="button" onClick={addList} className="eg-btn-primary eg-btn-sm">إضافة</button>
                  <button type="button" onClick={() => { setAddingKind(null); setNewListName(""); }} className="eg-btn-ghost eg-btn-sm">إلغاء</button>
                </div>
              </Field>
            )}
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
            <Field label={form.id ? "سعر الوحدة (اتركه فارغًا إذا لم ترغب في تغييره)" : "سعر الوحدة"}>
              <input type="number" min="0" step="any" value={form.unit_price}
                onChange={e => setForm(f => ({ ...f, unit_price: e.target.value }))} className="eg-input tabular-nums" />
            </Field>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-sm text-text">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={form.track_batch} onChange={e => setForm(f => ({ ...f, track_batch: e.target.checked }))} />
              تتبّع الدفعات
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={form.track_serial} onChange={e => setForm(f => ({ ...f, track_serial: e.target.checked }))} />
              تتبّع الأرقام التسلسلية
            </label>
          </div>
          <p className="flex items-center gap-1 text-xs text-subtext"><Lock className="size-3" />يُخزَّن السعر مشفّرًا، ولا يظهر إلا بعد إدخال كلمة المرور.</p>
          <FormError>{error}</FormError>
          <button type="submit" disabled={saving} className="eg-btn-primary w-full">
            {saving ? <Spinner /> : <Save className="size-4" />}
            {saving ? "جارٍ الحفظ..." : "حفظ"}
          </button>
        </form>
      </Modal>

      {/* عرض السعر بالباسورد */}
      <Modal open={!!priceFor} onClose={() => setPriceFor(null)} title={`سعر ${priceFor?.code ?? ""}`}>
        {priceStep === "password" ? (
          <form onSubmit={revealPrice} className="space-y-4">
            <p className="text-sm text-subtext">أدخل كلمة المرور لعرض السعر.</p>
            <Field label="كلمة المرور" required>
              <input type="password" value={pwd} onChange={e => setPwd(e.target.value)} className="eg-input" autoFocus autoComplete="current-password" />
            </Field>
            <FormError>{priceErr}</FormError>
            <button type="submit" disabled={priceBusy || !pwd} className="eg-btn-primary w-full">
              {priceBusy ? <Spinner /> : <Eye className="size-4" />}
              {priceBusy ? "جارٍ التحقق..." : "عرض السعر"}
            </button>
          </form>
        ) : (
          <div className="space-y-4 text-center">
            <p className="text-sm text-subtext">سعر الوحدة</p>
            <p className="text-3xl font-bold tabular-nums text-text">{priceValue}</p>
            <button type="button" onClick={() => setPriceFor(null)} className="eg-btn-ghost w-full">إغلاق</button>
          </div>
        )}
      </Modal>
    </Page>
  );
}
