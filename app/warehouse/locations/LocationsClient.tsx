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
  parent_id: number | null;
  level: Level;
  status: "ACTIVE" | "INACTIVE" | "FULL";
  capacity: number | null;
};

type Level = "AREA" | "RACK" | "SHELF" | "BIN" | "QUARANTINE";

const LEVELS: { value: Level; label: string; depth: number }[] = [
  { value: "AREA", label: "منطقة", depth: 0 },
  { value: "RACK", label: "رف", depth: 1 },
  { value: "SHELF", label: "شيلف", depth: 2 },
  { value: "BIN", label: "بن", depth: 3 },
  { value: "QUARANTINE", label: "حجر (مرتجعات)", depth: 0 },
];

// المستوى الأب المطلوب لكل مستوى (منطقة وحجر ملهمش أب)
const PARENT_LEVEL: Partial<Record<Level, Level>> = { RACK: "AREA", SHELF: "RACK", BIN: "SHELF" };

const STATUS_LABEL: Record<WhLocation["status"], string> = { ACTIVE: "نشط", INACTIVE: "موقوف", FULL: "ممتلئ" };
const CODE_RE = /^[A-Z0-9-]{2,20}$/;

type Form = { id: number | null; code: string; name: string; level: Level; parent_id: string; status: WhLocation["status"]; capacity: string };
const emptyForm = (): Form => ({ id: null, code: "", name: "", level: "AREA", parent_id: "", status: "ACTIVE", capacity: "" });

export default function LocationsClient({ initialLocations, canManage }: {
  initialLocations: WhLocation[]; canManage: boolean;
}) {
  const toast = useToast();
  const [locations, setLocations] = useState<WhLocation[]>(initialLocations);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<Form>(emptyForm());
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const byId = useMemo(() => new Map(locations.map(l => [l.id, l])), [locations]);
  const depthOf = (l: WhLocation) => LEVELS.find(x => x.value === l.level)?.depth ?? 0;
  // المواقع اللي ممكن تكون أب لموقع بمستوى معين
  const parentOptions = (level: Level) => {
    const need = PARENT_LEVEL[level];
    return need ? locations.filter(l => l.level === need && l.status !== "INACTIVE" && l.id !== form.id) : [];
  };

  const openNew = () => { setForm(emptyForm()); setError(""); setOpen(true); };
  const openEdit = (l: WhLocation) => {
    setForm({ id: l.id, code: l.code, name: l.name, level: l.level, parent_id: l.parent_id ? String(l.parent_id) : "", status: l.status, capacity: l.capacity ? String(l.capacity) : "" });
    setError(""); setOpen(true);
  };

  const validate = (): string => {
    const code = form.code.trim().toUpperCase();
    if (!CODE_RE.test(code)) return "الكود لازم يكون حروف إنجليزية كبيرة وأرقام و - (من 2 لـ 20 حرف)";
    if (locations.some(l => l.code === code && l.id !== form.id)) return "الكود ده مستخدم قبل كده";
    if (!form.name.trim()) return "اسم الموقع مطلوب";
    const need = PARENT_LEVEL[form.level];
    if (need) {
      if (!form.parent_id) return `لازم تختار ${LEVELS.find(x => x.value === need)?.label} الأب`;
      const parent = byId.get(Number(form.parent_id));
      if (!parent || parent.level !== need) return "الأب المختار مش من المستوى الصح";
    }
    if (form.capacity && (!(Number(form.capacity) > 0))) return "السعة لازم تكون رقم أكبر من صفر";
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
      level: form.level,
      parent_id: PARENT_LEVEL[form.level] ? Number(form.parent_id) : null,
      status: form.status,
      capacity: form.capacity ? Number(form.capacity) : null,
    };
    const req = form.id
      ? supabase.from("wh_locations").update(payload).eq("id", form.id).select("*").single()
      : supabase.from("wh_locations").insert(payload).select("*").single();
    const { data, error: dbErr } = await req;
    setSaving(false);
    if (dbErr) { setError(dbErr.message.includes("LOCATION_PARENT") ? "المستوى الأب غلط" : dbErr.message); return; }
    const saved = data as WhLocation;
    setLocations(prev => form.id
      ? prev.map(l => (l.id === saved.id ? saved : l))
      : [...prev, saved].sort((a, b) => a.code.localeCompare(b.code)));
    setOpen(false);
    toast.success(form.id ? "تم حفظ الموقع" : "تمت إضافة الموقع");
  };

  const sorted = useMemo(() => {
    // ترتيب شجري: كل موقع بعد أبوه مباشرة
    const kids = new Map<number | null, WhLocation[]>();
    for (const l of locations) {
      const k = l.parent_id ?? null;
      kids.set(k, [...(kids.get(k) ?? []), l]);
    }
    const out: WhLocation[] = [];
    const walk = (parent: number | null) => {
      for (const l of (kids.get(parent) ?? []).sort((a, b) => a.code.localeCompare(b.code))) {
        out.push(l);
        walk(l.id);
      }
    };
    walk(null);
    return out;
  }, [locations]);

  return (
    <Page width="6xl">
      <PageHeader
        title="مواقع المخزن"
        icon={MapPin}
        subtitle={<span className="tabular-nums">{locations.length} موقع</span>}
        actions={canManage ? (
          <button type="button" onClick={openNew} className="eg-btn-primary eg-btn-sm">
            <Plus className="size-3.5" />موقع جديد
          </button>
        ) : undefined}
      />
      <PageBody>
        {sorted.length === 0 ? (
          <div className="eg-card">
            <EmptyState icon={MapPin} message="لسه مفيش مواقع" description="ابدأ بإضافة منطقة، وبعدين الرفوف والشيلفات والبنات." />
          </div>
        ) : (
          <div className="eg-card !p-0 overflow-x-auto">
            <table className="eg-table min-w-[620px]">
              <thead>
                <tr>
                  <th>الكود</th><th>الاسم</th><th className="w-36">المستوى</th><th className="w-32">الأب</th>
                  <th className="w-24">السعة</th><th className="w-28">الحالة</th>
                  {canManage && <th className="w-16"><span className="sr-only">إجراءات</span></th>}
                </tr>
              </thead>
              <tbody>
                {sorted.map(l => (
                  <tr key={l.id}>
                    <td className="font-mono text-xs" style={{ paddingInlineStart: `${depthOf(l) * 1.25}rem` }}>{l.code}</td>
                    <td>{l.name}</td>
                    <td className="text-subtext">{LEVELS.find(x => x.value === l.level)?.label}</td>
                    <td className="font-mono text-xs">{l.parent_id ? byId.get(l.parent_id)?.code ?? "—" : "—"}</td>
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

      <Modal open={open} onClose={() => setOpen(false)} title={form.id ? "تعديل موقع" : "موقع جديد"}>
        <form onSubmit={save} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="الكود" required>
              <input value={form.code} onChange={e => setForm(f => ({ ...f, code: e.target.value.toUpperCase() }))}
                placeholder="مثال: A1 أو R1-S2" className="eg-input font-mono" dir="ltr" autoFocus />
            </Field>
            <Field label="الاسم" required>
              <input value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} className="eg-input" />
            </Field>
            <Field label="المستوى" required>
              <select value={form.level}
                onChange={e => setForm(f => ({ ...f, level: e.target.value as Level, parent_id: "" }))}
                className="eg-select">
                {LEVELS.map(l => <option key={l.value} value={l.value}>{l.label}</option>)}
              </select>
            </Field>
            {PARENT_LEVEL[form.level] && (
              <Field label={`الأب (${LEVELS.find(x => x.value === PARENT_LEVEL[form.level])?.label})`} required>
                <select value={form.parent_id} onChange={e => setForm(f => ({ ...f, parent_id: e.target.value }))} className="eg-select">
                  <option value="">— اختار —</option>
                  {parentOptions(form.level).map(p => <option key={p.id} value={p.id}>{p.code} — {p.name}</option>)}
                </select>
              </Field>
            )}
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
          <FormError>{error}</FormError>
          <button type="submit" disabled={saving} className={cn("eg-btn-primary w-full")}>
            {saving ? <Spinner /> : <Save className="size-4" />}
            {saving ? "جاري الحفظ..." : "حفظ"}
          </button>
        </form>
      </Modal>
    </Page>
  );
}
