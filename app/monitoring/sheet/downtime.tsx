"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import EmptyState from "@/components/ui/EmptyState";
import Field, { FormError } from "@/components/ui/Field";
import Modal from "@/components/ui/Modal";
import Spinner from "@/components/ui/Spinner";
import { Skeleton } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/Toast";
import { Pencil, Plus, TriangleAlert } from "lucide-react";
import { MACHINE_TYPES, MACHINE_TYPE_LABEL, type Machine, type MachineType } from "./shared";

/* ═══════════════════════════════════════════════════════════════
   أعطال الماكينات — القواعد (النوع يخص الماكينة، عطل مفتوح واحد، منع التداخل)
   موجودة في الداتابيز: supabase/066_machine_downtime.sql
   ═══════════════════════════════════════════════════════════════ */

export type DowntimeType = { id: number; name: string; machine_type: MachineType | null; active: boolean; sort_order: number };
export type Downtime = {
  id: number; machine_id: number; type_id: number; started_at: string; ended_at: string | null;
  note: string | null; created_by_name: string | null;
};

const PAGE = 1000;

export const fmtDuration = (ms: number) => {
  const min = Math.max(0, Math.floor(ms / 60000));
  const h = Math.floor(min / 60), m = min % 60;
  return h === 0 ? `${m} د` : m === 0 ? `${h} س` : `${h} س ${m} د`;
};

// قيمة <input type="datetime-local"> بالتوقيت المحلي
const toLocalInput = (d: Date) => {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};
const fmtTime = (iso: string) =>
  new Date(iso).toLocaleString("ar-EG", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

const typeOrder = (a: DowntimeType, b: DowntimeType) => a.sort_order - b.sort_order || a.id - b.id;

/* ─────────── البيانات ─────────── */

export function useDowntime(from: string, to: string, rangeOk: boolean) {
  const toast = useToast();
  const [rows, setRows] = useState<Downtime[] | null>(null);
  const [types, setTypes] = useState<DowntimeType[]>([]);
  const [version, setVersion] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const reload = useCallback(() => setVersion(v => v + 1), []);

  const range = useMemo(() => {
    if (!rangeOk) return null;
    const end = new Date(`${to}T00:00:00`);
    end.setDate(end.getDate() + 1);
    return { start: new Date(`${from}T00:00:00`).getTime(), end: end.getTime() };
  }, [from, to, rangeOk]);

  // العطل المستمر مدته بتزيد لوحدها
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const channel = supabase.channel("sheet-downtime")
      .on("postgres_changes", { event: "*", schema: "public", table: "machine_downtime" }, reload)
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [reload]);

  const loadTypes = useCallback(async () => {
    const { data, error } = await supabase.from("downtime_types")
      .select("id, name, machine_type, active, sort_order").order("sort_order").order("id");
    if (error) toast.error("تعذّر تحميل أنواع الأعطال: " + error.message);
    else setTypes(data as DowntimeType[]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { loadTypes(); }, [loadTypes]);

  useEffect(() => { setRows(null); }, [range]);
  useEffect(() => {
    if (!range) return;
    let cancelled = false;
    (async () => {
      const start = new Date(range.start).toISOString(), end = new Date(range.end).toISOString();
      const out: Downtime[] = [];
      for (let i = 0; ; i += PAGE) {
        // كل عطل بيتقاطع مع الفترة + المفتوح دايماً (علشان علامة "متوقفة")
        const { data, error } = await supabase.from("machine_downtime")
          .select("id, machine_id, type_id, started_at, ended_at, note, created_by_name")
          .or(`ended_at.is.null,and(started_at.lt."${end}",ended_at.gte."${start}")`)
          .order("started_at", { ascending: false }).order("id", { ascending: false })
          .range(i, i + PAGE - 1);
        if (cancelled) return;
        if (error) { toast.error("تعذّر تحميل سجل الأعطال: " + error.message); return; }
        out.push(...(data as Downtime[]));
        if (data.length < PAGE) break;
      }
      setNow(Date.now());
      setRows(out);
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range, version]);

  // الجزء من العطل اللي جوه الفترة المختارة
  const msInRange = useCallback((d: Downtime) => {
    if (!range) return 0;
    const s = Math.max(new Date(d.started_at).getTime(), range.start);
    const e = Math.min(d.ended_at ? new Date(d.ended_at).getTime() : now, range.end);
    return Math.max(0, e - s);
  }, [range, now]);

  const openByMachine = useMemo(
    () => new Map((rows ?? []).filter(d => !d.ended_at).map(d => [d.machine_id, d])), [rows]);
  const inRange = useMemo(
    () => (rows ?? []).filter(d => range && new Date(d.started_at).getTime() < range.end), [rows, range]);
  const totalFor = (machineId: number) =>
    inRange.reduce((a, d) => (d.machine_id === machineId ? a + msInRange(d) : a), 0);
  const typeName = (id: number) => types.find(t => t.id === id)?.name ?? "—";

  const endStop = async (d: Downtime) => {
    const { data, error } = await supabase.from("machine_downtime")
      .update({ ended_at: new Date().toISOString() }).eq("id", d.id).is("ended_at", null).select("id");
    if (error) { toast.error(error.message); return; }
    if (!data?.length) toast.error("العطل أُنهي بالفعل أو لا تملك صلاحية إنهائه");
    else toast.success("تم إنهاء العطل");
    reload();
  };

  return { rows, types, now, reload, loadTypes, openByMachine, inRange, msInRange, totalFor, typeName, endStop };
}

export type DowntimeData = ReturnType<typeof useDowntime>;

/* ─────────── تسجيل / تعديل عطل ─────────── */

export function DowntimeModal({ target, types, onClose, onSaved }: {
  target: { machine: Machine; row: Downtime | null } | null;
  types: DowntimeType[]; onClose: () => void; onSaved: () => void;
}) {
  return (
    <Modal open={!!target} onClose={onClose}
      title={target?.row ? "تعديل عطل" : "تسجيل عطل"} description={target && <bdi>{target.machine.name}</bdi>}>
      {target && (
        <DowntimeForm key={`${target.machine.id}:${target.row?.id ?? "new"}`} {...target} types={types}
          onSaved={() => { onSaved(); onClose(); }} />
      )}
    </Modal>
  );
}

function DowntimeForm({ machine, row, types, onSaved }: {
  machine: Machine; row: Downtime | null; types: DowntimeType[]; onSaved: () => void;
}) {
  const toast = useToast();
  const [typeId, setTypeId] = useState(row ? String(row.type_id) : "");
  const [start, setStart] = useState(() => toLocalInput(row ? new Date(row.started_at) : new Date()));
  const [end, setEnd] = useState(row?.ended_at ? toLocalInput(new Date(row.ended_at)) : "");
  const [note, setNote] = useState(row?.note ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  // المفعّل بس، ومعاه نوع السجل الحالي حتى لو اتعطّل
  const usable = types.filter(t => t.active || t.id === row?.type_id).sort(typeOrder);
  const general = usable.filter(t => !t.machine_type);
  const specific = usable.filter(t => t.machine_type
    && (t.machine_type === machine.machine_type || t.id === row?.type_id));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    if (!typeId) { setError("اختر نوع العطل"); return; }
    if (!start) { setError("حدّد وقت البداية"); return; }
    if (end && end < start) { setError("نهاية العطل قبل بدايته"); return; }
    setError(""); setSaving(true);
    const values = {
      type_id: Number(typeId), started_at: new Date(start).toISOString(),
      ended_at: end ? new Date(end).toISOString() : null, note: note.trim() || null,
    };
    const { data, error: err } = row
      ? await supabase.from("machine_downtime").update(values).eq("id", row.id).select("id")
      : await supabase.from("machine_downtime").insert({ ...values, machine_id: machine.id }).select("id");
    setSaving(false);
    if (err) { setError(err.message); return; }
    if (!data?.length) { setError("لم يُحفظ شيء — لا تملك صلاحية التعديل"); return; }
    toast.success(row ? "تم حفظ التعديل" : "تم تسجيل العطل");
    onSaved();
  };

  return (
    <form noValidate onSubmit={submit} className="space-y-4">
      <Field label="نوع العطل" required htmlFor="dt-type"
        hint={machine.machine_type ? undefined : "نوع الماكينة غير محدد، فتظهر الأنواع العامة فقط — حدّده من «إدارة الآلات»"}>
        <select id="dt-type" value={typeId} onChange={e => setTypeId(e.target.value)} className="eg-select" autoFocus>
          <option value="">— اختر —</option>
          {specific.length > 0 && (
            <optgroup label={machine.machine_type ? MACHINE_TYPE_LABEL[machine.machine_type] : "خاص بماكينة"}>
              {specific.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
            </optgroup>
          )}
          <optgroup label="عام">
            {general.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
          </optgroup>
        </select>
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="البداية" required htmlFor="dt-start">
          <input id="dt-start" type="datetime-local" value={start} onChange={e => setStart(e.target.value)} className="eg-input" />
        </Field>
        <Field label="النهاية" htmlFor="dt-end" hint="اتركها فارغة إذا كانت الماكينة ما زالت متوقفة">
          <input id="dt-end" type="datetime-local" value={end} min={start} onChange={e => setEnd(e.target.value)} className="eg-input" />
        </Field>
      </div>
      <Field label="ملاحظات" htmlFor="dt-note">
        <textarea id="dt-note" rows={2} value={note} onChange={e => setNote(e.target.value)} className="eg-input" />
      </Field>
      <FormError>{error}</FormError>
      <button type="submit" disabled={saving} className="eg-btn-primary w-full justify-center">
        {saving ? <Spinner /> : null}{row ? "حفظ التعديل" : "تسجيل العطل"}
      </button>
    </form>
  );
}

/* ─────────── سجل أعطال ماكينة ─────────── */

export function DowntimeLog({ data, machine, canLog, onEdit }: {
  data: DowntimeData; machine: Machine; canLog: boolean; onEdit: (row: Downtime) => void;
}) {
  const rows = data.inRange.filter(d => d.machine_id === machine.id);
  if (!data.rows) {
    return <div className="space-y-2 p-4">{[0, 1, 2].map(i => <Skeleton key={i} className="h-7 w-full" />)}</div>;
  }
  if (rows.length === 0) {
    return <EmptyState compact icon={TriangleAlert} message="لا توجد أعطال مسجلة على هذه الآلة في الفترة المحددة" />;
  }
  const byType = new Map<number, number>();
  rows.forEach(d => byType.set(d.type_id, (byType.get(d.type_id) ?? 0) + data.msInRange(d)));
  return (
    <>
      <div className="flex flex-wrap gap-2 border-b border-border/60 px-4 py-3">
        {Array.from(byType).sort((a, b) => b[1] - a[1]).map(([id, ms]) => (
          <span key={id} className="inline-flex items-center gap-2 rounded-md bg-card2 px-2 py-1 text-xs text-text">
            <bdi>{data.typeName(id)}</bdi>
            <span className="font-bold tabular-nums text-danger">{fmtDuration(ms)}</span>
          </span>
        ))}
      </div>
      <div className="max-h-[480px] overflow-auto">
        <table className="eg-table eg-table-compact min-w-[820px]">
          <thead>
            <tr>
              <th>نوع العطل</th><th className="w-36">البداية</th><th className="w-36">النهاية</th>
              <th className="w-24">المدة</th><th>ملاحظات</th><th className="w-32">سجّله</th>
              {canLog && <th className="w-12"><span className="sr-only">إجراء</span></th>}
            </tr>
          </thead>
          <tbody>
            {rows.map(d => (
              <tr key={d.id}>
                <td className="font-medium text-text"><bdi>{data.typeName(d.type_id)}</bdi></td>
                <td className="text-xs tabular-nums text-subtext">{fmtTime(d.started_at)}</td>
                <td className="text-xs tabular-nums text-subtext">
                  {d.ended_at ? fmtTime(d.ended_at) : <span className="font-semibold text-danger">مستمر</span>}
                </td>
                <td className="font-bold tabular-nums text-text">
                  {fmtDuration((d.ended_at ? new Date(d.ended_at).getTime() : data.now) - new Date(d.started_at).getTime())}
                </td>
                <td className="whitespace-normal text-subtext">{d.note ?? "—"}</td>
                <td className="text-xs text-subtext"><bdi>{d.created_by_name ?? "—"}</bdi></td>
                {canLog && (
                  <td>
                    <button type="button" onClick={() => onEdit(d)} aria-label="تعديل العطل" title="تعديل" className="eg-icon-btn">
                      <Pencil className="size-3.5" />
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

/* ─────────── إدارة الأنواع (المدير) ─────────── */

export function DowntimeTypesModal({ open, onClose, types, onChanged }: {
  open: boolean; onClose: () => void; types: DowntimeType[]; onChanged: () => void;
}) {
  const toast = useToast();
  const [name, setName] = useState("");
  const [machineType, setMachineType] = useState<"" | MachineType>("");
  const [busy, setBusy] = useState(false);
  const explain = (e: { code?: string; message: string }) => (e.code === "23505" ? "هذا النوع موجود بالفعل" : e.message);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    const { error } = await supabase.from("downtime_types").insert({ name: name.trim(), machine_type: machineType || null });
    setBusy(false);
    if (error) { toast.error(explain(error)); return; }
    setName("");
    toast.success("تمت إضافة النوع");
    onChanged();
  };
  const update = async (t: DowntimeType, patch: Partial<DowntimeType>) => {
    const { data, error } = await supabase.from("downtime_types").update(patch).eq("id", t.id).select("id");
    if (error || !data?.length) { toast.error(error ? explain(error) : "لا تملك صلاحية التعديل"); return false; }
    onChanged();
    return true;
  };

  const groups = [
    { key: null as MachineType | null, label: "عام — لكل الماكينات" },
    ...MACHINE_TYPES.map(m => ({ key: m.key as MachineType | null, label: m.label })),
  ];
  return (
    <Modal open={open} onClose={onClose} title="أنواع الأعطال"
      description="النوع المعطّل لا يظهر في التسجيل الجديد، وتبقى سجلاته القديمة. تغيير الاسم يظهر في السجلات القديمة أيضاً.">
      <div className="space-y-5">
        <form onSubmit={add} className="flex flex-col gap-2 sm:flex-row">
          <input value={name} onChange={e => setName(e.target.value)} aria-label="اسم النوع الجديد"
            placeholder="اسم النوع الجديد" className="eg-input min-w-0 sm:flex-1" />
          <div className="flex gap-2">
            <select value={machineType} onChange={e => setMachineType(e.target.value as "" | MachineType)}
              aria-label="يخص ماكينة" className="eg-select min-w-0 flex-1 sm:w-36 sm:flex-none">
              <option value="">كل الماكينات</option>
              {MACHINE_TYPES.map(m => <option key={m.key} value={m.key}>{m.label}</option>)}
            </select>
            <button type="submit" disabled={busy || !name.trim()} className="eg-btn-primary shrink-0">
              {busy ? <Spinner /> : <Plus className="size-4" />}إضافة
            </button>
          </div>
        </form>
        {groups.map(g => (
          <section key={g.key ?? "all"} className="space-y-1.5">
            <h3 className="text-xs font-semibold text-subtext">{g.label}</h3>
            {types.filter(t => t.machine_type === g.key).sort(typeOrder).map(t => (
              <div key={t.id} className="flex items-center gap-2">
                <input key={t.name} defaultValue={t.name} dir="auto" aria-label={`اسم النوع ${t.name}`}
                  onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }}
                  onBlur={async e => {
                    const el = e.currentTarget, v = el.value.trim();
                    if (!v || v === t.name) { el.value = t.name; return; }
                    if (!(await update(t, { name: v }))) el.value = t.name;
                  }}
                  className={cn("eg-input eg-input-sm min-w-0 flex-1", !t.active && "line-through opacity-60")} />
                <button type="button" onClick={() => update(t, { active: !t.active })}
                  className={cn(t.active ? "eg-btn-danger-soft" : "eg-btn-ghost", "eg-btn-xs w-14")}>
                  {t.active ? "تعطيل" : "تفعيل"}
                </button>
              </div>
            ))}
          </section>
        ))}
      </div>
    </Modal>
  );
}
