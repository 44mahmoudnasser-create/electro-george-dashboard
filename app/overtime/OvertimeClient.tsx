"use client";
import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import { deptLabel } from "@/lib/roles";
import Badge from "@/components/ui/Badge";
import EmptyState from "@/components/ui/EmptyState";
import Spinner from "@/components/ui/Spinner";
import { Skeleton } from "@/components/ui/Skeleton";
import { Page, PageHeader, PageBody } from "@/components/ui/Page";
import { StatPill } from "@/components/ui/StatCard";
import { Tabs } from "@/components/ui/Tabs";
import { useToast } from "@/components/ui/Toast";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import {
  Clock, CheckCheck, X, Undo2, UserPlus, History, Building2, MapPin, ChevronRight, ChevronLeft,
} from "lucide-react";

type Tech = { id: number; name: string; department: string | null; route: string | null };
type DayRow = {
  tech_id: number; status: "pending" | "approved" | "rejected";
  requested_by: string | null; requested_at: string | null; decided_by: string | null; decided_at: string | null;
};
type HistoryRow = { tech_id: number; date: string; status: "approved" | "rejected"; decided_by: string | null; decided_at: string | null };
// حالة الفني في اليوم بعد تعديلات المدير
type EntryState = "pending" | "removed" | "added" | "approved" | "rejected";
type Entry = { tech_id: number; state: EntryState; row?: DayRow };
type View = "dept" | "route" | "history";

const NO_DEPT = "—";
const NO_ROUTE = "بدون خط سير";
const RESIGNED = "resigned";

// خط السير متسجل بأكتر من شكل (مسافات، أ/ا، ة/ه): بنوحده للتجميع
const normRoute = (r: string | null) =>
  (r ?? "").trim().replace(/\s+/g, " ").replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي");

const addDays = (d: string, n: number) => {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};
const fmtDate = (d: string) =>
  new Date(`${d}T00:00:00`).toLocaleDateString("ar-EG", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
const fmtShort = (d: string) =>
  new Date(`${d}T00:00:00`).toLocaleDateString("ar-EG", { weekday: "short", day: "numeric", month: "short" });
const fmtTime = (ts: string | null) =>
  ts ? new Date(ts).toLocaleString("ar-EG", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "";

const STATE_BADGE: Record<EntryState, { label: string; tone: "warning" | "danger" | "success" | "accent" }> = {
  pending: { label: "طلب السكرتارية", tone: "warning" },
  removed: { label: "سيُرفض", tone: "danger" },
  added: { label: "إضافة المدير", tone: "accent" },
  approved: { label: "معتمد", tone: "success" },
  rejected: { label: "مرفوض", tone: "danger" },
};
const STATE_ORDER: Record<EntryState, number> = { pending: 0, added: 1, removed: 2, approved: 3, rejected: 4 };

export default function OvertimeClient({
  initialDate, pendingDays: initialPendingDays, initialHistory, technicians, userNames,
}: {
  initialDate: string;
  pendingDays: { date: string; count: number }[];
  initialHistory: HistoryRow[];
  technicians: Tech[];
  userNames: Record<string, string>;
}) {
  const toast = useToast();
  const confirm = useConfirm();
  const [view, setView] = useState<View>("dept");
  const [date, setDate] = useState(initialDate);
  const [dayRows, setDayRows] = useState<DayRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [removed, setRemoved] = useState<number[]>([]);
  const [added, setAdded] = useState<number[]>([]);
  const [addPick, setAddPick] = useState("");
  const [saving, setSaving] = useState(false);
  const [pendingDays, setPendingDays] = useState(initialPendingDays);
  const [history, setHistory] = useState<HistoryRow[]>(initialHistory);

  const techById = useMemo(() => new Map(technicians.map(t => [t.id, t] as const)), [technicians]);
  const nameOf = (id: number) => techById.get(id)?.name ?? `#${id}`;

  // اسم العرض لكل خط سير (أول شكل متسجل)
  const routeLabel = useMemo(() => {
    const m = new Map<string, string>();
    technicians.forEach(t => {
      const k = normRoute(t.route);
      if (k && !m.has(k)) m.set(k, (t.route ?? "").trim().replace(/\s+/g, " "));
    });
    return m;
  }, [technicians]);
  const routeOf = (id: number) => {
    const k = normRoute(techById.get(id)?.route ?? null);
    return k ? routeLabel.get(k) ?? k : NO_ROUTE;
  };
  const deptOf = (id: number) => techById.get(id)?.department || NO_DEPT;
  const deptName = (d: string) => deptLabel(d === NO_DEPT ? null : d);

  /* ─────────── تحميل اليوم ─────────── */
  const loadDay = async (d: string) => {
    setLoading(true);
    const { data, error } = await supabase.from("overtime")
      .select("tech_id, status, requested_by, requested_at, decided_by, decided_at")
      .eq("date", d)
      .not("status", "is", null);
    setLoading(false);
    if (error) { toast.error(error.message); return; }
    setDayRows((data ?? []) as DayRow[]);
  };

  const refreshPendingDays = async () => {
    const { data } = await supabase.from("overtime").select("date").eq("status", "pending").limit(5000);
    const counts = new Map<string, number>();
    (data ?? []).forEach(r => counts.set(r.date, (counts.get(r.date) ?? 0) + 1));
    setPendingDays(Array.from(counts, ([d, count]) => ({ date: d, count })).sort((a, b) => a.date.localeCompare(b.date)));
  };

  useEffect(() => {
    setRemoved([]); setAdded([]); setAddPick("");
    loadDay(date);
    if (typeof window !== "undefined") window.history.replaceState(null, "", `/overtime?date=${date}`);
  }, [date]);

  const dirty = removed.length > 0 || added.length > 0;
  const changeDate = async (d: string) => {
    if (!d || d === date) return;
    if (dirty && !(await confirm({
      title: "توجد تعديلات غير معتمدة",
      message: "إذا غيّرت اليوم ستضيع الإضافات والاستبعادات اللي لسه ما اتعتمدتش.",
      confirmText: "تجاهل التعديلات",
      tone: "primary",
    }))) return;
    setDate(d);
  };

  /* ─────────── قائمة اليوم ─────────── */
  const entries = useMemo<Entry[]>(() => {
    const list: Entry[] = dayRows.map(r => ({
      tech_id: r.tech_id,
      row: r,
      state: r.status === "pending" ? (removed.includes(r.tech_id) ? "removed" : "pending") : r.status,
    }));
    added.forEach(id => {
      const i = list.findIndex(e => e.tech_id === id);
      if (i >= 0) list[i] = { ...list[i], state: "added" };   // مرفوض قبل كده ورجعه المدير
      else list.push({ tech_id: id, state: "added" });
    });
    return list;
  }, [dayRows, removed, added]);

  const counts = useMemo(() => {
    const c = (s: EntryState) => entries.filter(e => e.state === s).length;
    return { pending: c("pending"), added: c("added"), removed: c("removed"), approved: c("approved"), rejected: c("rejected") };
  }, [entries]);
  const toApprove = entries.filter(e => e.state === "pending" || e.state === "added").map(e => e.tech_id);
  const toReject = entries.filter(e => e.state === "removed").map(e => e.tech_id);

  // أي فني مش في القائمة (أو مرفوض) ينفع يتضاف — من غير المستقيلين
  const addable = useMemo(() => {
    const busy = new Set(entries.filter(e => e.state !== "rejected").map(e => e.tech_id));
    return technicians.filter(t => !busy.has(t.id) && (t.department ?? "").toLowerCase() !== RESIGNED);
  }, [entries, technicians]);

  const groups = useMemo(() => {
    const keyOf = view === "route" ? routeOf : deptOf;
    const map = new Map<string, Entry[]>();
    entries.forEach(e => {
      const k = keyOf(e.tech_id);
      if (!map.has(k)) map.set(k, []);
      map.get(k)!.push(e);
    });
    const last = view === "route" ? NO_ROUTE : NO_DEPT;
    return Array.from(map, ([key, list]) => ({
      key,
      title: view === "route" ? key : deptName(key),
      list: list.sort((a, b) => STATE_ORDER[a.state] - STATE_ORDER[b.state] || nameOf(a.tech_id).localeCompare(nameOf(b.tech_id), "ar")),
    })).sort((a, b) => (a.key === last ? 1 : b.key === last ? -1 : a.title.localeCompare(b.title, "ar")));
  }, [entries, view, techById, routeLabel]);

  const addOptions = useMemo(() => {
    const keyOf = view === "route" ? routeOf : deptOf;
    const map = new Map<string, Tech[]>();
    addable.forEach(t => {
      const k = keyOf(t.id);
      if (!map.has(k)) map.set(k, []);
      map.get(k)!.push(t);
    });
    return Array.from(map, ([key, list]) => ({ key, label: view === "route" ? key : deptName(key), list }))
      .sort((a, b) => a.label.localeCompare(b.label, "ar"));
  }, [addable, view, techById, routeLabel]);

  const toggleRemove = (id: number) =>
    setRemoved(p => (p.includes(id) ? p.filter(x => x !== id) : [...p, id]));
  const addTech = () => {
    const id = Number(addPick);
    if (!id) return;
    setAdded(p => (p.includes(id) ? p : [...p, id]));
    setAddPick("");
  };

  /* ─────────── اعتماد اليوم ─────────── */
  const approveDay = async () => {
    if (saving || (toApprove.length === 0 && toReject.length === 0)) return;
    const ok = await confirm({
      title: `اعتماد العمل الإضافي — ${fmtDate(date)}`,
      message: `اعتماد ${toApprove.length} فني${toReject.length ? ` ورفض ${toReject.length}` : ""}.`,
      confirmText: "اعتماد",
      tone: "primary",
    });
    if (!ok) return;
    setSaving(true);
    const { error } = await supabase.rpc("review_overtime", { p_date: date, p_approve: toApprove, p_reject: toReject });
    setSaving(false);
    if (error) { toast.error(error.message); return; }
    const now = new Date().toISOString();
    setHistory(prev => [
      ...toApprove.map(id => ({ tech_id: id, date, status: "approved" as const, decided_by: null, decided_at: now })),
      ...toReject.map(id => ({ tech_id: id, date, status: "rejected" as const, decided_by: null, decided_at: now })),
      ...prev,
    ]);
    toast.success(`تم اعتماد ${toApprove.length}${toReject.length ? ` ورفض ${toReject.length}` : ""}`);
    setRemoved([]); setAdded([]);
    await Promise.all([loadDay(date), refreshPendingDays()]);
  };

  const otherPendingDays = pendingDays.filter(p => p.date !== date);
  const actionCount = toApprove.length + toReject.length;

  return (
    <Page>
      <PageHeader
        title="اعتماد العمل الإضافي"
        icon={Clock}
        subtitle={view === "history" ? "القرارات في آخر 30 يوم" : fmtDate(date)}
        actions={view !== "history" && <>
          <div className="flex items-center gap-1">
            <button type="button" onClick={() => changeDate(addDays(date, -1))} aria-label="اليوم السابق" title="اليوم السابق"
              className="eg-btn-ghost eg-btn-sm eg-btn-icon"><ChevronRight className="size-4" /></button>
            <input type="date" value={date} onChange={e => changeDate(e.target.value)} aria-label="اليوم"
              className="eg-input eg-input-sm w-40" />
            <button type="button" onClick={() => changeDate(addDays(date, 1))} aria-label="اليوم التالي" title="اليوم التالي"
              className="eg-btn-ghost eg-btn-sm eg-btn-icon"><ChevronLeft className="size-4" /></button>
          </div>
          <button type="button" onClick={approveDay} disabled={saving || loading || actionCount === 0} className="eg-btn-success eg-btn-sm">
            {saving ? <Spinner className="size-3.5" /> : <CheckCheck className="size-3.5" />}
            اعتماد اليوم ({toApprove.length}{toReject.length ? ` · رفض ${toReject.length}` : ""})
          </button>
        </>}
        tabs={
          <Tabs<View>
            value={view}
            onChange={setView}
            ariaLabel="طريقة العرض"
            items={[
              { value: "dept", label: "حسب القسم", icon: <Building2 className="size-3.5" /> },
              { value: "route", label: "حسب خط السير", icon: <MapPin className="size-3.5" /> },
              { value: "history", label: "السجل (آخر 30 يوم)", icon: <History className="size-3.5" /> },
            ]}
          />
        }
      >
        {view !== "history" && otherPendingDays.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="text-subtext">أيام أخرى بانتظار الاعتماد:</span>
            {otherPendingDays.map(p => (
              <button key={p.date} type="button" onClick={() => changeDate(p.date)} className="eg-chip hover:bg-warning/10">
                {fmtShort(p.date)} <span className="text-warning">({p.count})</span>
              </button>
            ))}
          </div>
        )}
      </PageHeader>
      <PageBody>
        {view === "history" ? (
          <div className="eg-card overflow-hidden !p-0">
            {history.length === 0 ? (
              <EmptyState icon={History} message="لا توجد قرارات في آخر 30 يوم" />
            ) : (
              <div className="overflow-x-auto">
                <table className="eg-table eg-table-compact min-w-[720px]">
                  <thead>
                    <tr>
                      <th>اليوم</th>
                      <th>الفني</th>
                      <th>القسم</th>
                      <th>خط السير</th>
                      <th>القرار</th>
                      <th>وقت القرار</th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.map(h => (
                      <tr key={`${h.tech_id}-${h.date}-${h.decided_at}`}>
                        <td className="whitespace-nowrap">
                          <button type="button" onClick={() => { setView("dept"); changeDate(h.date); }} className="text-accent hover:underline">
                            {fmtShort(h.date)}
                          </button>
                        </td>
                        <td className="font-medium text-text">{nameOf(h.tech_id)}</td>
                        <td>{deptName(deptOf(h.tech_id))}</td>
                        <td>{routeOf(h.tech_id)}</td>
                        <td>
                          <Badge label={h.status === "approved" ? "معتمد" : "مرفوض"} tone={h.status === "approved" ? "success" : "danger"} />
                        </td>
                        <td className="whitespace-nowrap text-xs text-subtext">
                          {fmtTime(h.decided_at)}{h.decided_by && userNames[h.decided_by] ? ` · ${userNames[h.decided_by]}` : ""}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : (
          <>
            <div className="eg-card flex flex-wrap items-center gap-2">
              <StatPill label="بانتظار الاعتماد" value={counts.pending} tone="warning" />
              <StatPill label="إضافة المدير" value={counts.added} tone="accent" />
              <StatPill label="سيُرفض" value={counts.removed} tone="danger" />
              <StatPill label="معتمد" value={counts.approved} tone="success" />
              <StatPill label="مرفوض" value={counts.rejected} tone="muted" />
              <div className="ms-auto flex flex-wrap items-center gap-2">
                <select value={addPick} onChange={e => setAddPick(e.target.value)} disabled={loading || saving}
                  aria-label="إضافة فني" className="eg-select eg-input-sm w-64">
                  <option value="">— إضافة فني للقائمة —</option>
                  {addOptions.map(g => (
                    <optgroup key={g.key} label={g.label}>
                      {g.list.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                    </optgroup>
                  ))}
                </select>
                <button type="button" onClick={addTech} disabled={!addPick || loading || saving} className="eg-btn-ghost eg-btn-sm">
                  <UserPlus className="size-3.5" />إضافة
                </button>
              </div>
            </div>

            {loading ? (
              <div className="eg-card space-y-2">
                {Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-8 w-full" />)}
              </div>
            ) : entries.length === 0 ? (
              <div className="eg-card">
                <EmptyState icon={CheckCheck} message="لا يوجد عمل إضافي في هذا اليوم"
                  description="الطلبات بتوصل هنا لما السكرتارية تعلّم «عمل إضافي» في صفحة الحضور وتحفظ. ممكن تضيف فنيين من القائمة فوق." />
              </div>
            ) : groups.map(g => {
              const waiting = g.list.filter(e => e.state === "pending" || e.state === "added").length;
              return (
                <div key={g.key} className="eg-card overflow-hidden !p-0">
                  <div className="flex flex-wrap items-center gap-2 border-b border-border/60 px-4 py-3">
                    {view === "route" ? <MapPin className="size-4 text-subtext" /> : <Building2 className="size-4 text-subtext" />}
                    <h2 className="text-sm font-semibold text-text">{g.title}</h2>
                    <span className="text-xs text-subtext">{g.list.length} فني{waiting ? ` · ${waiting} للاعتماد` : ""}</span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="eg-table eg-table-compact min-w-[600px]">
                      <thead>
                        <tr>
                          <th>الفني</th>
                          <th>{view === "route" ? "القسم" : "خط السير"}</th>
                          <th className="w-36">الحالة</th>
                          <th className="w-28 text-center">إجراء</th>
                        </tr>
                      </thead>
                      <tbody>
                        {g.list.map(e => {
                          const b = STATE_BADGE[e.state];
                          const by = e.state === "pending" || e.state === "removed"
                            ? (e.row?.requested_by ? userNames[e.row.requested_by] : null)
                            : (e.state === "approved" || e.state === "rejected") && e.row?.decided_by ? userNames[e.row.decided_by] : null;
                          return (
                            <tr key={e.tech_id} className={cn(
                              e.state === "removed" && "bg-danger/[0.05]",
                              e.state === "added" && "bg-accent/[0.05]",
                              e.state === "rejected" && "opacity-60",
                            )}>
                              <td>
                                <div className={cn("font-medium text-text", e.state === "removed" && "line-through opacity-60")}>{nameOf(e.tech_id)}</div>
                                {by && <div className="text-[11px] text-subtext">{e.state === "approved" || e.state === "rejected" ? "قرار" : "طلب"}: {by}</div>}
                              </td>
                              <td className="text-xs text-subtext">{view === "route" ? deptName(deptOf(e.tech_id)) : routeOf(e.tech_id)}</td>
                              <td><Badge label={b.label} tone={b.tone} /></td>
                              <td className="text-center">
                                {(e.state === "pending" || e.state === "removed") && (
                                  <button type="button" disabled={saving} onClick={() => toggleRemove(e.tech_id)}
                                    className={e.state === "removed" ? "eg-btn-ghost eg-btn-sm" : "eg-btn-subtle eg-btn-sm text-danger"}>
                                    {e.state === "removed" ? <><Undo2 className="size-3.5" />تراجع</> : <><X className="size-3.5" />استبعاد</>}
                                  </button>
                                )}
                                {e.state === "added" && (
                                  <button type="button" disabled={saving} onClick={() => setAdded(p => p.filter(x => x !== e.tech_id))}
                                    className="eg-btn-subtle eg-btn-sm text-danger">
                                    <X className="size-3.5" />إزالة
                                  </button>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })}
          </>
        )}
      </PageBody>
    </Page>
  );
}
