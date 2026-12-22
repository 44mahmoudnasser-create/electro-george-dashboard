"use client";
import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import Badge from "@/components/ui/Badge";
import EmptyState from "@/components/ui/EmptyState";
import { Skeleton } from "@/components/ui/Skeleton";
import { FilterChip } from "@/components/ui/Filters";
import { useToast } from "@/components/ui/Toast";
import { AlertTriangle, CheckCircle2, History, Hammer, Settings, TriangleAlert } from "lucide-react";
import { DowntimeLog, DowntimeModal, DowntimeTypesModal, fmtDuration, useDowntime, type Downtime } from "./downtime";
import {
  STAGES, STAGE_LABEL, WoCell, compareItems, fmt, getWO, isLate, routeOf,
  type Machine, type QueueItem, type Stage, type StageInfo,
} from "./shared";

/* ═══════════════════════════════════════════════════════════════
   تبويب الآلات: كارت لكل آلة، والشغل الجاهز ليها، وسجل إنتاجها في فترة
   ═══════════════════════════════════════════════════════════════ */

type LogRow = {
  key: string; machine_id: number | null; stage: string; qty: number; note: string | null; created_at: string;
  item: { description: string; part_no: string | null; wo_number: string | null } | null;
};

const PAGE = 1000;
const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? v[0] : v) ?? null;

// اليوم بالتوقيت المحلي (YYYY-MM-DD)، مع إزاحة بالأيام
const localDay = (offset = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const PRESETS = [
  { label: "اليوم", days: 0 },
  { label: "آخر 7 أيام", days: 6 },
  { label: "آخر 30 يوم", days: 29 },
];

// سجلات الصاج في الفترة. آخر مرحلة في المسار بتتسجل في الجدولين في نفس اللحظة
// (log_sheet_substage بتنادي log_production)، فبناخد سجل المرحلة ونتجاهل نسخته علشان الكمية ماتتحسبش مرتين.
async function fetchLogs(from: string, to: string): Promise<LogRow[]> {
  const start = new Date(`${from}T00:00:00`).toISOString();
  const endDay = new Date(`${to}T00:00:00`);
  endDay.setDate(endDay.getDate() + 1);
  const end = endDay.toISOString();

  const readAll = async (table: "wo_substage_log" | "wo_production_log") => {
    const out: any[] = [];
    for (let i = 0; ; i += PAGE) {
      let q = supabase.from(table)
        .select("id, production_item_id, machine_id, stage, qty, note, created_at, item:wo_production_items(description, part_no, work_order:work_orders(wo_number))")
        .gte("created_at", start).lt("created_at", end);
      if (table === "wo_production_log") q = q.eq("stage", "sheet");
      const { data, error } = await q.order("id", { ascending: false }).range(i, i + PAGE - 1);
      if (error) throw new Error(error.message);
      out.push(...(data ?? []));
      if ((data ?? []).length < PAGE) return out;
    }
  };

  const [subs, prods] = await Promise.all([readAll("wo_substage_log"), readAll("wo_production_log")]);
  const viaRoute = new Set(subs.map(s => `${s.production_item_id}|${s.created_at}`));
  const toRow = (prefix: string) => (r: any): LogRow => {
    const item = one<any>(r.item);
    return {
      key: `${prefix}${r.id}`, machine_id: r.machine_id, stage: r.stage, qty: Number(r.qty) || 0,
      note: r.note, created_at: r.created_at,
      item: item ? { description: item.description, part_no: item.part_no, wo_number: one<any>(item.work_order)?.wo_number ?? null } : null,
    };
  };
  return [
    ...subs.map(toRow("s")),
    ...prods.filter(p => !viaRoute.has(`${p.production_item_id}|${p.created_at}`)).map(toRow("p")),
  ].sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export default function SheetMachinesTab({
  machines, queue, stageInfo, refreshKey, canLog, canManageTypes, onLog, onManage,
}: {
  machines: Machine[];
  queue: QueueItem[];
  stageInfo: (it: QueueItem, stage: Stage) => StageInfo | null;
  refreshKey: unknown;   // بيتغير مع أي تسجيل جديد، فالسجل بيتحمّل تاني
  canLog: boolean;
  canManageTypes: boolean;
  onLog: (item: QueueItem, stage: Stage, machineId: number) => void;
  onManage: () => void;
}) {
  const toast = useToast();
  const [from, setFrom] = useState(() => localDay());
  const [to, setTo] = useState(() => localDay());
  const [logs, setLogs] = useState<LogRow[] | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);

  const rangeOk = !!from && !!to && from <= to;
  const downtime = useDowntime(from, to, rangeOk);
  const [stopTarget, setStopTarget] = useState<{ machine: Machine; row: Downtime | null } | null>(null);
  const [typesOpen, setTypesOpen] = useState(false);
  const [ending, setEnding] = useState<number | null>(null);
  useEffect(() => { setLogs(null); }, [from, to]);
  useEffect(() => {
    if (!rangeOk) return;
    let cancelled = false;
    // مهلة بسيطة: التسجيل الواحد بيغيّر أكتر من حاجة، ونحمّل مرة واحدة
    const timer = setTimeout(() => {
      fetchLogs(from, to)
        .then(rows => { if (!cancelled) setLogs(rows); })
        .catch(e => { if (!cancelled) { setLogs(prev => prev ?? []); toast.error("تعذّر تحميل سجل الآلات: " + e.message); } });
    }, 250);
    return () => { cancelled = true; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from, to, rangeOk, refreshKey]);

  // الشغل الجاهز لكل مرحلة (آلات المرحلة الواحدة بتشتغل على نفس القائمة)
  const readyByStage = useMemo(() => {
    const sorted = [...queue].sort(compareItems);
    return Object.fromEntries(STAGES.map(s => [s.key, sorted
      .map(it => ({ item: it, stage: s.key, available: stageInfo(it, s.key)?.available ?? 0 }))
      .filter(r => r.available > 0)])) as Record<Stage, { item: QueueItem; stage: Stage; available: number }[]>;
  }, [queue, stageInfo]);
  const readyFor = (m: Machine) => (m.stage ? readyByStage[m.stage] : STAGES.flatMap(s => readyByStage[s.key]));

  const totals = useMemo(() => {
    const map = new Map<number | null, { qty: number; count: number }>();
    (logs ?? []).forEach(l => {
      const t = map.get(l.machine_id) ?? { qty: 0, count: 0 };
      t.qty += l.qty; t.count++;
      map.set(l.machine_id, t);
    });
    return map;
  }, [logs]);

  // الآلات الشغالة الأول، ومرتبة بترتيب المراحل
  const ordered = useMemo(() => {
    const rank = (m: Machine) => (m.stage ? STAGES.findIndex(s => s.key === m.stage) : STAGES.length);
    return [...machines].sort((a, b) =>
      Number(b.active) - Number(a.active) || rank(a) - rank(b) || a.name.localeCompare(b.name));
  }, [machines]);

  const machine = ordered.find(m => m.id === selectedId) ?? ordered[0];
  if (!machine) {
    return (
      <div className="eg-card">
        <EmptyState icon={Settings} message="لا توجد آلات مسجلة بعد"
          action={<button type="button" onClick={onManage} className="eg-btn-primary eg-btn-sm">إضافة آلة</button>} />
      </div>
    );
  }

  const ready = readyFor(machine);
  const machineLogs = (logs ?? []).filter(l => l.machine_id === machine.id);
  const unassigned = totals.get(null);
  const noRoute = queue.filter(it => routeOf(it).length === 0).length;
  const periodLabel = from === to ? (from === localDay() ? "اليوم" : from) : "في الفترة";

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        {PRESETS.map(p => (
          <FilterChip key={p.label} active={from === localDay(-p.days) && to === localDay()}
            onClick={() => { setFrom(localDay(-p.days)); setTo(localDay()); }}>{p.label}</FilterChip>
        ))}
        <label className="flex items-center gap-1.5 text-xs text-subtext">من
          <input type="date" value={from} max={to || undefined} onChange={e => setFrom(e.target.value)} className="eg-input eg-input-sm w-36" />
        </label>
        <label className="flex items-center gap-1.5 text-xs text-subtext">إلى
          <input type="date" value={to} min={from || undefined} onChange={e => setTo(e.target.value)} className="eg-input eg-input-sm w-36" />
        </label>
        {!rangeOk && <span className="text-xs text-danger">اختر فترة صحيحة</span>}
      </div>

      {/* كارت لكل آلة */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {ordered.map(m => {
          const on = m.id === machine.id;
          const pieces = readyFor(m).reduce((a, r) => a + r.available, 0);
          const stop = downtime.openByMachine.get(m.id);
          return (
            <div key={m.id} className={cn("eg-card overflow-hidden !p-0 transition-colors hover:border-border-strong",
              stop && "!border-danger/50", on && "!border-accent/50 bg-accent/[0.04] ring-1 ring-accent/30", !m.active && "opacity-60")}>
            <button type="button" onClick={() => setSelectedId(m.id)} aria-pressed={on}
              className="flex w-full flex-col gap-3 p-4 text-start hover:bg-card2/40">
              <span className="flex w-full items-center justify-between gap-2">
                <span dir="auto" className={cn("min-w-0 truncate text-sm font-semibold", on ? "text-accent" : "text-text")}>{m.name}</span>
                {stop ? <Badge label="متوقفة" tone="danger" /> : m.active
                  ? <Badge label={m.stage ? STAGE_LABEL[m.stage] : "كل المراحل"} tone="neutral" dot={false} />
                  : <Badge label="معطّلة" tone="danger" dot={false} />}
              </span>
              <span className="grid w-full grid-cols-2 gap-3">
                <span>
                  <span className="block text-2xl font-bold leading-8 tabular-nums text-text">{logs ? fmt(totals.get(m.id)?.qty ?? 0) : "…"}</span>
                  <span className="block text-[11px] text-subtext">قطعة أنتجتها {periodLabel}</span>
                </span>
                <span className="border-s border-border/70 ps-3">
                  <span className={cn("block text-2xl font-bold leading-8 tabular-nums", pieces > 0 ? "text-warning" : "text-subtext")}>{fmt(pieces)}</span>
                  <span className="block text-[11px] text-subtext">قطعة جاهزة للمرحلة</span>
                </span>
              </span>
            </button>
              <div className="flex min-h-11 flex-wrap items-center justify-between gap-2 border-t border-border/60 px-4 py-2 text-xs">
                {stop ? (
                  <span className="min-w-0 text-danger">
                    <bdi className="font-semibold">{downtime.typeName(stop.type_id)}</bdi> · منذ{" "}
                    <span className="tabular-nums">{fmtDuration(downtime.now - new Date(stop.started_at).getTime())}</span>
                  </span>
                ) : (
                  <span className="text-subtext">توقف {periodLabel}: <span className="font-semibold tabular-nums text-text">
                    {downtime.rows ? fmtDuration(downtime.totalFor(m.id)) : "…"}</span></span>
                )}
                {canLog && (stop ? (
                  <button type="button" disabled={ending === stop.id} className="eg-btn-success eg-btn-xs"
                    onClick={async () => { setEnding(stop.id); await downtime.endStop(stop); setEnding(null); }}>
                    <CheckCircle2 className="size-3.5" />إنهاء العطل
                  </button>
                ) : m.active && (
                  <button type="button" onClick={() => setStopTarget({ machine: m, row: null })} className="eg-btn-danger-soft eg-btn-xs">
                    <TriangleAlert className="size-3.5" />تسجيل عطل
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      {unassigned && (
        <p className="flex items-center gap-1.5 text-xs text-warning">
          <AlertTriangle className="size-3.5 shrink-0" />
          <span><span className="tabular-nums">{fmt(unassigned.qty)}</span> قطعة {periodLabel} سُجِّلت بدون تحديد آلة، ولا تظهر على أي آلة.</span>
        </p>
      )}

      {/* الشغل الجاهز للآلة */}
      <section className="eg-card overflow-hidden !p-0">
        <SectionHead icon={Hammer} title="العمل الجاهز" machine={machine.name}
          summary={`${ready.length} بند · ${fmt(ready.reduce((a, r) => a + r.available, 0))} قطعة`} />
        {ready.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="eg-table eg-table-compact min-w-[800px]">
              <thead>
                <tr>
                  <th className="w-40">أمر العمل</th><th>الوصف</th><th className="w-28">Part No.</th>
                  <th className="w-24">الخامة</th><th className="w-20">السُمك</th>
                  {!machine.stage && <th className="w-20">المرحلة</th>}
                  <th className="w-20">المتاح</th><th className="w-28">إجراء</th>
                </tr>
              </thead>
              <tbody>
                {ready.map(({ item, stage, available }) => (
                  <tr key={`${item.id}:${stage}`}>
                    <td><WoCell wo={getWO(item)} late={isLate(item)} /></td>
                    <td className="whitespace-normal break-words text-text">{item.description}</td>
                    <td className="font-mono text-xs text-subtext">{item.part_no ?? "—"}</td>
                    <td>{item.sheet_steel ?? "—"}</td>
                    <td className="tabular-nums">{item.thickness ?? "—"}</td>
                    {!machine.stage && <td>{STAGE_LABEL[stage]}</td>}
                    <td className="font-bold tabular-nums text-warning">{fmt(available)}</td>
                    <td>
                      <button type="button" disabled={!machine.active} onClick={() => onLog(item, stage, machine.id)}
                        title={machine.active ? undefined : "الآلة معطّلة"} className="eg-btn-primary eg-btn-xs">
                        تسجيل {STAGE_LABEL[stage]}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState compact icon={Hammer} message="لا يوجد عمل جاهز لهذه الآلة حالياً"
            description={noRoute > 0 ? `${noRoute} بند بدون مسار — حدِّد المسار من تبويب المتابعة ليظهر العمل على الآلات.` : undefined} />
        )}
      </section>

      {/* سجل الأعطال */}
      <section className="eg-card overflow-hidden !p-0">
        <SectionHead icon={TriangleAlert} title="سجل الأعطال" machine={machine.name}
          summary={downtime.rows ? `إجمالي التوقف ${periodLabel}: ${fmtDuration(downtime.totalFor(machine.id))}` : undefined}
          action={canManageTypes && (
            <button type="button" onClick={() => setTypesOpen(true)} className="eg-btn-ghost eg-btn-xs">
              <Settings className="size-3.5" />أنواع الأعطال
            </button>
          )} />
        <DowntimeLog data={downtime} machine={machine} canLog={canLog} onEdit={row => setStopTarget({ machine, row })} />
      </section>
      <DowntimeModal target={stopTarget} types={downtime.types} onClose={() => setStopTarget(null)} onSaved={downtime.reload} />
      <DowntimeTypesModal open={typesOpen} onClose={() => setTypesOpen(false)} types={downtime.types} onChanged={downtime.loadTypes} />

      {/* سجل الآلة */}
      <section className="eg-card overflow-hidden !p-0">
        <SectionHead icon={History} title="سجل الإنتاج" machine={machine.name}
          summary={logs ? `${machineLogs.length} تسجيل · ${fmt(totals.get(machine.id)?.qty ?? 0)} قطعة` : undefined} />
        {!logs ? (
          <div className="space-y-2 p-4">{[0, 1, 2].map(i => <Skeleton key={i} className="h-7 w-full" />)}</div>
        ) : machineLogs.length > 0 ? (
          <div className="max-h-[480px] overflow-auto">
            <table className="eg-table eg-table-compact min-w-[720px]">
              <thead>
                <tr>
                  <th className="w-40">الوقت</th><th className="w-32">أمر العمل</th><th>الوصف</th>
                  <th className="w-24">المرحلة</th><th className="w-20">الكمية</th><th>ملاحظات</th>
                </tr>
              </thead>
              <tbody>
                {machineLogs.map(l => (
                  <tr key={l.key}>
                    <td className="text-xs tabular-nums text-subtext">
                      {new Date(l.created_at).toLocaleString("ar-EG", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                    </td>
                    <td className="font-mono text-[13px] font-semibold text-accent">{l.item?.wo_number ?? "—"}</td>
                    <td className="whitespace-normal break-words text-text">{l.item?.description ?? "—"}</td>
                    <td>{STAGE_LABEL[l.stage as Stage] ?? "صاج مباشر"}</td>
                    <td className="font-bold tabular-nums text-success">{fmt(l.qty)}</td>
                    <td className="whitespace-normal text-subtext">{l.note ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState compact icon={History} message="لا يوجد إنتاج مسجل على هذه الآلة في الفترة المحددة" />
        )}
      </section>
    </>
  );
}

function SectionHead({ icon: Icon, title, machine, summary, action }: {
  icon: typeof History; title: string; machine: string; summary?: string; action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-border/60 px-4 py-3">
      <Icon className="size-4 text-muted" />
      <h2 className="text-sm font-semibold text-text">{title} — <bdi>{machine}</bdi></h2>
      {summary && <span className="ms-auto text-xs tabular-nums text-subtext">{summary}</span>}
      {action}
    </div>
  );
}
