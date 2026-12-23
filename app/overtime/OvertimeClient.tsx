"use client";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import { deptLabel } from "@/lib/roles";
import Badge from "@/components/ui/Badge";
import EmptyState from "@/components/ui/EmptyState";
import Spinner from "@/components/ui/Spinner";
import { Skeleton } from "@/components/ui/Skeleton";
import { Page, PageHeader, PageBody } from "@/components/ui/Page";
import { StatPill } from "@/components/ui/StatCard";
import { Tabs, Segmented } from "@/components/ui/Tabs";
import { useToast } from "@/components/ui/Toast";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import {
  Clock, Moon, CheckCheck, X, Undo2, UserPlus, History, Building2, MapPin, ChevronRight, ChevronLeft,
} from "lucide-react";

type Tech = { id: number; name: string; department: string | null; route: string | null };
type DayRow = {
  tech_id: number; status: "pending" | "approved" | "rejected";
  requested_by: string | null; requested_at: string | null; decided_by: string | null; decided_at: string | null;
};
type HistoryRow = { tech_id: number; date: string; status: "approved" | "rejected"; decided_by: string | null; decided_at: string | null };
// حالة الفني في اليوم بعد تعديلات المدير
// revoked = معتمد والمدير شاله (هيتلغي اعتماده مع "اعتماد اليوم")
type EntryState = "pending" | "removed" | "added" | "approved" | "revoked" | "rejected";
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
  revoked: { label: "سيُلغى اعتماده", tone: "danger" },
  added: { label: "إضافة المدير", tone: "accent" },
  approved: { label: "معتمد", tone: "success" },
  rejected: { label: "مرفوض", tone: "danger" },
};
const STATE_ORDER: Record<EntryState, number> = { pending: 0, added: 1, removed: 2, approved: 3, revoked: 4, rejected: 5 };

// نوع الطلب: العمل الإضافي أو البيات — نفس الشاشة ونفس القواعد، جدول مختلف
export type ApprovalKind = "overtime" | "bayat";
const KINDS: Record<ApprovalKind, { table: string; rpc: string; label: string; title: string }> = {
  overtime: { table: "overtime", rpc: "review_overtime", label: "العمل الإضافي", title: "عمل إضافي" },
  bayat: { table: "bayat", rpc: "review_bayat", label: "البيات", title: "بيات" },
};

export default function OvertimeClient({
  kind, readOnly, kindCounts, initialDate, pendingDays: initialPendingDays, initialHistory, technicians, userNames,
}: {
  kind: ApprovalKind;
  readOnly: boolean;   // عرض فقط: من غير أي أزرار اعتماد أو تعديل
  kindCounts: Record<ApprovalKind, number>;
  initialDate: string;
  pendingDays: { date: string; count: number }[];
  initialHistory: HistoryRow[];
  technicians: Tech[];
  userNames: Record<string, string>;
}) {
  const K = KINDS[kind];
  const router = useRouter();
  const toast = useToast();
  const confirm = useConfirm();
  const [view, setView] = useState<View>("dept");
  const [date, setDate] = useState(initialDate);
  const [dayRows, setDayRows] = useState<DayRow[]>([]);
  // فنيين مينفعش يتضافوا في اليوم ده (060): غائب، أو عليه النوع التاني (عمل إضافي ↔ بيات)
  const [blocked, setBlocked] = useState<Map<number, string>>(new Map());
  const [loading, setLoading] = useState(true);
  const [removed, setRemoved] = useState<number[]>([]);
  const [added, setAdded] = useState<number[]>([]);
  const [addQuery, setAddQuery] = useState("");
  const [addOpen, setAddOpen] = useState(false);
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
    const other = kind === "bayat"
      ? { table: "overtime", flag: "has_overtime", label: "عليه عمل إضافي" }
      : { table: "bayat", flag: "has_bayat", label: "عليه بيات" };
    const [{ data, error }, absent, otherRows] = await Promise.all([
      supabase.from(K.table)
        .select("tech_id, status, requested_by, requested_at, decided_by, decided_at")
        .eq("date", d)
        .not("status", "is", null),
      supabase.from("attendance").select("tech_id").eq("date", d).eq("status", "غياب"),
      supabase.from(other.table).select("tech_id").eq("date", d).or(`${other.flag}.eq.true,status.eq.pending`),
    ]);
    setLoading(false);
    if (error) { toast.error(error.message); return; }
    const b = new Map<number, string>();
    (otherRows.data ?? []).forEach((r: any) => b.set(r.tech_id, other.label));
    (absent.data ?? []).forEach((r: any) => b.set(r.tech_id, "غائب"));
    setBlocked(b);
    setDayRows((data ?? []) as DayRow[]);
  };

  const refreshPendingDays = async () => {
    const { data } = await supabase.from(K.table).select("date").eq("status", "pending").limit(5000);
    const counts = new Map<string, number>();
    (data ?? []).forEach(r => counts.set(r.date, (counts.get(r.date) ?? 0) + 1));
    setPendingDays(Array.from(counts, ([d, count]) => ({ date: d, count })).sort((a, b) => a.date.localeCompare(b.date)));
  };

  useEffect(() => {
    setRemoved([]); setAdded([]); setAddQuery("");
    loadDay(date);
    if (typeof window !== "undefined") window.history.replaceState(null, "", `/overtime?${kind === "bayat" ? "kind=bayat&" : ""}date=${date}`);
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
      state: r.status === "pending" ? (removed.includes(r.tech_id) ? "removed" : "pending")
        : r.status === "approved" ? (removed.includes(r.tech_id) ? "revoked" : "approved")
        : r.status,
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
    return { pending: c("pending"), added: c("added"), removed: c("removed"), approved: c("approved"), revoked: c("revoked"), rejected: c("rejected") };
  }, [entries]);
  const toApprove = entries.filter(e => e.state === "pending" || e.state === "added").map(e => e.tech_id);
  const toReject = entries.filter(e => e.state === "removed" || e.state === "revoked").map(e => e.tech_id);

  // أي فني مش في القائمة (أو مرفوض) ينفع يتضاف — من غير المستقيلين
  const addable = useMemo(() => {
    const busy = new Set(entries.filter(e => e.state !== "rejected").map(e => e.tech_id));
    return technicians.filter(t => !busy.has(t.id) && (t.department ?? "").toLowerCase() !== RESIGNED);
  }, [entries, technicians]);

  // قائمة اليوم مجمعة بالقسم
  const groups = useMemo(() => {
    const map = new Map<string, Entry[]>();
    entries.forEach(e => {
      const k = deptOf(e.tech_id);
      if (!map.has(k)) map.set(k, []);
      map.get(k)!.push(e);
    });
    return Array.from(map, ([key, list]) => ({
      key,
      title: deptName(key),
      list: list.sort((a, b) => STATE_ORDER[a.state] - STATE_ORDER[b.state] || nameOf(a.tech_id).localeCompare(nameOf(b.tech_id), "ar")),
    })).sort((a, b) => (a.key === NO_DEPT ? 1 : b.key === NO_DEPT ? -1 : a.title.localeCompare(b.title, "ar")));
  }, [entries, techById]);

  // خطوط السير: عدد الفنيين في كل خط (المعتمد + اللي هيتعتمد)
  // (cancelled = اللي اتشالوا وهيترفضوا مع "اعتماد اليوم"، زي إلغاء خط سير كامل)
  const routeSummary = useMemo(() => {
    const map = new Map<string, { approved: number; waiting: number; cancelled: number; ids: number[]; addedIds: number[] }>();
    entries.forEach(e => {
      if (e.state === "rejected") return;
      const k = routeOf(e.tech_id);
      const s = map.get(k) ?? { approved: 0, waiting: 0, cancelled: 0, ids: [], addedIds: [] };
      if (e.state === "approved") s.approved++;
      else if (e.state === "removed" || e.state === "revoked") s.cancelled++;
      else s.waiting++;
      if (e.state === "added") s.addedIds.push(e.tech_id); else s.ids.push(e.tech_id);
      map.set(k, s);
    });
    return Array.from(map, ([route, s]) => ({ route, ...s, total: s.approved + s.waiting }))
      .sort((a, b) => (a.route === NO_ROUTE ? 1 : b.route === NO_ROUTE ? -1 : b.total - a.total || a.route.localeCompare(b.route, "ar")));
  }, [entries, techById, routeLabel]);

  // إلغاء خط سير كامل: كل فنيين الخط (طلبات ومعتمدين) بيتشالوا، والإضافات بتتلغي
  const cancelRoute = async (r: (typeof routeSummary)[number]) => {
    const ok = await confirm({
      title: `إلغاء خط السير: ${r.route}`,
      message: `هيتشال ${r.total} فني من ${K.label} في ${fmtDate(date)}. الإلغاء بيتنفذ لما تضغط «اعتماد اليوم».`,
      confirmText: "إلغاء الخط",
      tone: "danger",
    });
    if (!ok) return;
    setRemoved(p => Array.from(new Set([...p, ...r.ids])));
    setAdded(p => p.filter(id => !r.addedIds.includes(id)));
  };
  const restoreRoute = (r: (typeof routeSummary)[number]) =>
    setRemoved(p => p.filter(id => !r.ids.includes(id)));

  // البحث في إضافة فني: بالاسم أو القسم أو خط السير
  const addMatches = useMemo(() => {
    const q = normRoute(addQuery).toLowerCase();
    const list = q
      ? addable.filter(t => normRoute(`${t.name} ${deptName(t.department || NO_DEPT)} ${t.route ?? ""}`).toLowerCase().includes(q))
      : addable;
    return list.slice(0, 50);
  }, [addable, addQuery]);

  const toggleRemove = (id: number) =>
    setRemoved(p => (p.includes(id) ? p.filter(x => x !== id) : [...p, id]));
  const addTech = (id: number) => {
    const why = blocked.get(id);
    if (why) { toast.error(`${nameOf(id)} ${why} في اليوم ده — مينفعش يتضاف`); return; }
    setAdded(p => (p.includes(id) ? p : [...p, id]));
    setAddQuery("");
    setAddOpen(false);
    toast.success(`تمت إضافة ${nameOf(id)} — اضغط «اعتماد اليوم» للاعتماد`);
  };

  /* ─────────── اعتماد اليوم ─────────── */
  const approveDay = async () => {
    if (saving || (toApprove.length === 0 && toReject.length === 0)) return;
    const ok = await confirm({
      title: `اعتماد ${K.label} — ${fmtDate(date)}`,
      message: `اعتماد ${toApprove.length} فني${toReject.length ? ` ورفض ${toReject.length}` : ""}.`,
      confirmText: "اعتماد",
      tone: "primary",
    });
    if (!ok) return;
    setSaving(true);
    const { error } = await supabase.rpc(K.rpc, { p_date: date, p_approve: toApprove, p_reject: toReject });
    setSaving(false);
    if (error) { toast.error(error.message); return; }
    const now = new Date().toISOString();
    setHistory(prev => [
      ...toApprove.map(id => ({ tech_id: id, date, status: "approved" as const, decided_by: null, decided_at: now })),
      ...toReject.map(id => ({ tech_id: id, date, status: "rejected" as const, decided_by: null, decided_at: now })),
      ...prev,
    ]);
    fetch("/api/overtime/notify", { method: "POST" }).catch(() => {});   // إشعار قسم النقل
    toast.success(`تم اعتماد ${toApprove.length}${toReject.length ? ` ورفض ${toReject.length}` : ""}`);
    setRemoved([]); setAdded([]);
    await Promise.all([loadDay(date), refreshPendingDays()]);
  };

  const otherPendingDays = pendingDays.filter(p => p.date !== date);
  const actionCount = toApprove.length + toReject.length;

  return (
    <Page>
      <PageHeader
        title={readOnly ? K.label : `اعتماد ${K.label}`}
        icon={kind === "bayat" ? Moon : Clock}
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
          {!readOnly && <button type="button" onClick={approveDay} disabled={saving || loading || actionCount === 0} className="eg-btn-success eg-btn-sm">
            {saving ? <Spinner className="size-3.5" /> : <CheckCheck className="size-3.5" />}
            اعتماد اليوم ({toApprove.length}{toReject.length ? ` · رفض ${toReject.length}` : ""})
          </button>}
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
        <Segmented<ApprovalKind>
          value={kind}
          onChange={async k => {
            if (k === kind) return;
            if (dirty && !(await confirm({
              title: "توجد تعديلات غير معتمدة",
              message: "لو غيّرت التبويب هتضيع الإضافات والاستبعادات اللي لسه ما اتعتمدتش.",
              confirmText: "تجاهل التعديلات",
              tone: "primary",
            }))) return;
            router.push(`/overtime?${k === "bayat" ? "kind=bayat&" : ""}date=${date}`);
          }}
          ariaLabel="نوع الطلب"
          items={[
            { value: "overtime", label: "العمل الإضافي", count: kindCounts.overtime || undefined, icon: <Clock className="size-3.5" /> },
            { value: "bayat", label: "البيات", count: kindCounts.bayat || undefined, icon: <Moon className="size-3.5" /> },
          ]}
        />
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
              {!readOnly && <>
                <StatPill label="إضافة المدير" value={counts.added} tone="accent" />
                <StatPill label="سيُرفض / يُلغى" value={counts.removed + counts.revoked} tone="danger" />
              </>}
              <StatPill label="معتمد" value={counts.approved} tone="success" />
              <StatPill label="مرفوض" value={counts.rejected} tone="muted" />
              {/* إضافة فني: بحث بالاسم أو القسم أو خط السير */}
              {!readOnly && <div className="relative ms-auto w-full sm:w-72">
                <UserPlus className="pointer-events-none absolute start-2.5 top-1/2 size-3.5 -translate-y-1/2 text-subtext" />
                <input
                  type="search"
                  value={addQuery}
                  disabled={loading || saving}
                  onChange={e => { setAddQuery(e.target.value); setAddOpen(true); }}
                  onFocus={() => setAddOpen(true)}
                  onBlur={() => setTimeout(() => setAddOpen(false), 150)}
                  onKeyDown={e => {
                    if (e.key === "Enter") {
                      const first = addMatches.find(t => !blocked.has(t.id));
                      if (first) { e.preventDefault(); addTech(first.id); }
                    }
                    if (e.key === "Escape") setAddOpen(false);
                  }}
                  placeholder="إضافة فني: ابحث بالاسم أو القسم أو خط السير"
                  aria-label="بحث لإضافة فني"
                  role="combobox"
                  aria-expanded={addOpen}
                  className="eg-input eg-input-sm w-full ps-8"
                />
                {addOpen && (
                  <div role="listbox"
                    className="absolute inset-x-0 top-full z-30 mt-1 max-h-72 overflow-y-auto rounded-lg border border-border bg-card shadow-lg">
                    {addMatches.length === 0 ? (
                      <div className="px-3 py-2 text-xs text-subtext">لا يوجد فني مطابق</div>
                    ) : addMatches.map(t => (
                      <button key={t.id} type="button" role="option" aria-selected={false}
                        aria-disabled={blocked.has(t.id)}
                        onMouseDown={e => { e.preventDefault(); addTech(t.id); }}
                        className={cn("flex w-full items-center justify-between gap-2 px-3 py-1.5 text-start text-sm",
                          blocked.has(t.id) ? "cursor-not-allowed opacity-50" : "hover:bg-accent/10")}>
                        <span className="flex min-w-0 items-center gap-1.5">
                          <span className="truncate text-text">{t.name}</span>
                          {blocked.has(t.id) && <Badge label={blocked.get(t.id)!} tone="danger" dot={false} className="text-[10px]" />}
                        </span>
                        <span className="shrink-0 text-[11px] text-subtext">
                          {[deptName(t.department || NO_DEPT), routeOf(t.id) !== NO_ROUTE ? routeOf(t.id) : null].filter(Boolean).join(" · ")}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>}
            </div>

            {loading ? (
              <div className="eg-card space-y-2">
                {Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-8 w-full" />)}
              </div>
            ) : view === "route" ? (
              <div className="eg-card overflow-hidden !p-0">
                {routeSummary.length === 0 ? (
                  <EmptyState icon={MapPin} message={`لا يوجد ${K.title} في هذا اليوم`} />
                ) : (
                  <table className="eg-table eg-table-compact">
                    <thead>
                      <tr>
                        <th>خط السير</th>
                        <th className="w-32 text-center">عدد الفنيين</th>
                        <th className="w-28 text-center">معتمد</th>
                        <th className="w-32 text-center">بانتظار الاعتماد</th>
                        {!readOnly && <th className="w-36 text-center">إجراء</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {routeSummary.map(r => (
                        <tr key={r.route} className={cn(r.total === 0 && "bg-danger/[0.05]")}>
                          <td className="font-medium text-text">
                            <span className={cn("inline-flex items-center gap-1.5", r.total === 0 && "line-through opacity-60")}>
                              <MapPin className="size-3.5 text-subtext" />{r.route}
                            </span>
                            {r.cancelled > 0 && (
                              <div className="text-[11px] text-danger">
                                {r.total === 0 ? `الخط هيتلغي (${r.cancelled} فني)` : `${r.cancelled} فني هيتشال`}
                              </div>
                            )}
                          </td>
                          <td className="text-center text-base font-bold tabular-nums text-text">{r.total}</td>
                          <td className="text-center tabular-nums text-success">{r.approved || "—"}</td>
                          <td className="text-center tabular-nums text-warning">{r.waiting || "—"}</td>
                          {!readOnly && <td className="text-center">
                            {r.total > 0 ? (
                              <button type="button" disabled={saving} onClick={() => cancelRoute(r)}
                                className="eg-btn-subtle eg-btn-sm text-danger">
                                <X className="size-3.5" />إلغاء الخط
                              </button>
                            ) : r.cancelled > 0 && (
                              <button type="button" disabled={saving} onClick={() => restoreRoute(r)} className="eg-btn-ghost eg-btn-sm">
                                <Undo2 className="size-3.5" />تراجع
                              </button>
                            )}
                          </td>}
                        </tr>
                      ))}
                      <tr className="border-t-2 border-border bg-accent/5 font-semibold">
                        <td>الإجمالي ({routeSummary.filter(r => r.total > 0).length} خط)</td>
                        <td className="text-center tabular-nums">{routeSummary.reduce((s, r) => s + r.total, 0)}</td>
                        <td className="text-center tabular-nums text-success">{routeSummary.reduce((s, r) => s + r.approved, 0)}</td>
                        <td className="text-center tabular-nums text-warning">{routeSummary.reduce((s, r) => s + r.waiting, 0)}</td>
                        {!readOnly && <td />}
                      </tr>
                    </tbody>
                  </table>
                )}
              </div>
            ) : entries.length === 0 ? (
              <div className="eg-card">
                <EmptyState icon={CheckCheck} message={`لا يوجد ${K.title} في هذا اليوم`}
                  description={readOnly ? undefined : `الطلبات بتوصل هنا لما السكرتارية تعلّم «${K.title}» في صفحة الحضور وتحفظ. ممكن تضيف فنيين من القائمة فوق.`} />
              </div>
            ) : groups.map(g => {
              const waiting = g.list.filter(e => e.state === "pending" || e.state === "added").length;
              return (
                <div key={g.key} className="eg-card overflow-hidden !p-0">
                  <div className="flex flex-wrap items-center gap-2 border-b border-border/60 px-4 py-3">
                    <Building2 className="size-4 text-subtext" />
                    <h2 className="text-sm font-semibold text-text">{g.title}</h2>
                    <span className="text-xs text-subtext">{g.list.length} فني{waiting ? ` · ${waiting} للاعتماد` : ""}</span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="eg-table eg-table-compact min-w-[600px]">
                      <thead>
                        <tr>
                          <th>الفني</th>
                          <th>خط السير</th>
                          <th className="w-36">الحالة</th>
                          {!readOnly && <th className="w-28 text-center">إجراء</th>}
                        </tr>
                      </thead>
                      <tbody>
                        {g.list.map(e => {
                          const b = STATE_BADGE[e.state];
                          const by = e.state === "pending" || e.state === "removed"
                            ? (e.row?.requested_by ? userNames[e.row.requested_by] : null)
                            : (e.state === "approved" || e.state === "revoked" || e.state === "rejected") && e.row?.decided_by ? userNames[e.row.decided_by] : null;
                          return (
                            <tr key={e.tech_id} className={cn(
                              (e.state === "removed" || e.state === "revoked") && "bg-danger/[0.05]",
                              e.state === "added" && "bg-accent/[0.05]",
                              e.state === "rejected" && "opacity-60",
                            )}>
                              <td>
                                <div className={cn("font-medium text-text", (e.state === "removed" || e.state === "revoked") && "line-through opacity-60")}>{nameOf(e.tech_id)}</div>
                                {by && <div className="text-[11px] text-subtext">{e.state === "approved" || e.state === "revoked" || e.state === "rejected" ? "قرار" : "طلب"}: {by}</div>}
                              </td>
                              <td className="text-xs text-subtext">{routeOf(e.tech_id)}</td>
                              <td><Badge label={b.label} tone={b.tone} /></td>
                              {!readOnly && <td className="text-center">
                                {(e.state === "approved" || e.state === "revoked") && (
                                  <button type="button" disabled={saving} onClick={() => toggleRemove(e.tech_id)}
                                    title={e.state === "approved" ? "إلغاء الاعتماد (يتنفذ مع «اعتماد اليوم»)" : undefined}
                                    className={e.state === "revoked" ? "eg-btn-ghost eg-btn-sm" : "eg-btn-subtle eg-btn-sm text-danger"}>
                                    {e.state === "revoked" ? <><Undo2 className="size-3.5" />تراجع</> : <><X className="size-3.5" />إزالة</>}
                                  </button>
                                )}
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
                              </td>}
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
