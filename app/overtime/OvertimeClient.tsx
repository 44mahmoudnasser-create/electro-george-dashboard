"use client";
import { useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import { deptLabel } from "@/lib/roles";
import Badge from "@/components/ui/Badge";
import EmptyState from "@/components/ui/EmptyState";
import Spinner from "@/components/ui/Spinner";
import { Page, PageHeader, PageBody, SectionHeader } from "@/components/ui/Page";
import { Tabs } from "@/components/ui/Tabs";
import { useToast } from "@/components/ui/Toast";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { Clock, CheckCheck, Check, X, Undo2, UserPlus, History } from "lucide-react";

type Tech = { id: number; name: string; department: string | null; route: string | null };
type PendingRow = { tech_id: number; date: string; requested_by: string | null; requested_at: string | null };
type HistoryRow = { tech_id: number; date: string; status: "approved" | "rejected"; decided_by: string | null; decided_at: string | null };
// طلب = يوم + قسم (كل اللي السكرتارية بعتته لنفس اليوم في نفس القسم)
type Batch = { key: string; date: string; dept: string; requests: PendingRow[] };
type Edits = { removed: number[]; added: number[] };
type Tab = "pending" | "history";

const NO_DEPT = "—";
const fmtDate = (d: string) =>
  new Date(`${d}T00:00:00`).toLocaleDateString("ar-EG", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
const fmtTime = (ts: string | null) =>
  ts ? new Date(ts).toLocaleString("ar-EG", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "";

export default function OvertimeClient({
  initialPending, initialHistory, technicians, userNames,
}: {
  initialPending: PendingRow[];
  initialHistory: HistoryRow[];
  technicians: Tech[];
  userNames: Record<string, string>;
}) {
  const toast = useToast();
  const confirm = useConfirm();
  const [tab, setTab] = useState<Tab>("pending");
  const [pending, setPending] = useState<PendingRow[]>(initialPending);
  const [history, setHistory] = useState<HistoryRow[]>(initialHistory);
  const [edits, setEdits] = useState<Record<string, Edits>>({});
  const [busy, setBusy] = useState<string | null>(null);   // مفتاح الطلب اللي بيتعتمد، أو "all"
  const [addPick, setAddPick] = useState<Record<string, string>>({});

  const techById = useMemo(() => new Map(technicians.map(t => [t.id, t] as const)), [technicians]);
  const deptOf = (id: number) => techById.get(id)?.department || NO_DEPT;
  const nameOf = (id: number) => techById.get(id)?.name ?? `#${id}`;

  const batches = useMemo<Batch[]>(() => {
    const map = new Map<string, Batch>();
    pending.forEach(r => {
      const dept = deptOf(r.tech_id);
      const key = `${r.date}|${dept}`;
      if (!map.has(key)) map.set(key, { key, date: r.date, dept, requests: [] });
      map.get(key)!.requests.push(r);
    });
    return Array.from(map.values()).sort((a, b) => a.date.localeCompare(b.date) || a.dept.localeCompare(b.dept));
  }, [pending, techById]);

  // الأقسام لقائمة الإضافة: قسم الطلب الأول وبعده الباقي
  const techsByDept = useMemo(() => {
    const m = new Map<string, Tech[]>();
    technicians.forEach(t => {
      const d = t.department || NO_DEPT;
      if (!m.has(d)) m.set(d, []);
      m.get(d)!.push(t);
    });
    return m;
  }, [technicians]);

  const editsFor = (key: string): Edits => edits[key] ?? { removed: [], added: [] };
  const patchEdits = (key: string, fn: (e: Edits) => Edits) =>
    setEdits(prev => ({ ...prev, [key]: fn(prev[key] ?? { removed: [], added: [] }) }));

  const toggleRemove = (key: string, techId: number) =>
    patchEdits(key, e => ({
      ...e,
      removed: e.removed.includes(techId) ? e.removed.filter(x => x !== techId) : [...e.removed, techId],
    }));
  const removeAdded = (key: string, techId: number) =>
    patchEdits(key, e => ({ ...e, added: e.added.filter(x => x !== techId) }));
  const addTech = (b: Batch) => {
    const id = Number(addPick[b.key]);
    if (!id) return;
    patchEdits(b.key, e => (e.added.includes(id) ? e : { ...e, added: [...e.added, id] }));
    setAddPick(p => ({ ...p, [b.key]: "" }));
  };

  const planFor = (b: Batch) => {
    const e = editsFor(b.key);
    const requested = b.requests.map(r => r.tech_id);
    const approve = [...requested.filter(id => !e.removed.includes(id)), ...e.added.filter(id => !requested.includes(id))];
    const reject = requested.filter(id => e.removed.includes(id));
    return { approve, reject };
  };

  // تنفيذ القرار على طلب واحد (يوم + قسم)
  const applyBatch = async (b: Batch) => {
    const { approve, reject } = planFor(b);
    const { error } = await supabase.rpc("review_overtime", { p_date: b.date, p_approve: approve, p_reject: reject });
    if (error) throw new Error(error.message);
    const now = new Date().toISOString();
    const done = new Set([...approve, ...reject]);
    setPending(prev => prev.filter(r => !(r.date === b.date && done.has(r.tech_id))));
    setHistory(prev => [
      ...approve.map(id => ({ tech_id: id, date: b.date, status: "approved" as const, decided_by: null, decided_at: now })),
      ...reject.map(id => ({ tech_id: id, date: b.date, status: "rejected" as const, decided_by: null, decided_at: now })),
      ...prev,
    ]);
    setEdits(prev => { const n = { ...prev }; delete n[b.key]; return n; });
    return { approved: approve.length, rejected: reject.length };
  };

  const approveBatch = async (b: Batch) => {
    if (busy) return;
    const { approve, reject } = planFor(b);
    const ok = await confirm({
      title: `اعتماد العمل الإضافي — ${deptLabel(b.dept === NO_DEPT ? null : b.dept)}`,
      message: `${fmtDate(b.date)}: اعتماد ${approve.length} فني${reject.length ? ` ورفض ${reject.length}` : ""}.`,
      confirmText: "اعتماد",
      tone: "primary",
    });
    if (!ok) return;
    setBusy(b.key);
    try {
      const r = await applyBatch(b);
      toast.success(`تم اعتماد ${r.approved}${r.rejected ? ` ورفض ${r.rejected}` : ""}`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const approveAll = async () => {
    if (busy || batches.length === 0) return;
    const totals = batches.map(planFor).reduce((s, p) => ({ a: s.a + p.approve.length, r: s.r + p.reject.length }), { a: 0, r: 0 });
    const ok = await confirm({
      title: "اعتماد كل الطلبات",
      message: `اعتماد ${totals.a} فني${totals.r ? ` ورفض ${totals.r}` : ""} في ${batches.length} طلب.`,
      confirmText: "اعتماد الكل",
      tone: "primary",
    });
    if (!ok) return;
    setBusy("all");
    let a = 0, r = 0;
    try {
      for (const b of batches) {
        const res = await applyBatch(b);
        a += res.approved; r += res.rejected;
      }
      toast.success(`تم اعتماد ${a}${r ? ` ورفض ${r}` : ""}`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const pendingCount = pending.length;

  return (
    <Page>
      <PageHeader
        title="اعتماد العمل الإضافي"
        icon={Clock}
        subtitle={pendingCount
          ? `${pendingCount} فني بانتظار الاعتماد في ${batches.length} طلب`
          : "لا توجد طلبات بانتظار الاعتماد"}
        actions={tab === "pending" && batches.length > 0 && (
          <button type="button" onClick={approveAll} disabled={!!busy} className="eg-btn-success eg-btn-sm">
            {busy === "all" ? <Spinner className="size-3.5" /> : <CheckCheck className="size-3.5" />}
            اعتماد الكل
          </button>
        )}
        tabs={
          <Tabs<Tab>
            value={tab}
            onChange={setTab}
            ariaLabel="العمل الإضافي"
            items={[
              { value: "pending", label: "بانتظار الاعتماد", count: pendingCount, icon: <Clock className="size-3.5" /> },
              { value: "history", label: "السجل (آخر 30 يوم)", icon: <History className="size-3.5" /> },
            ]}
          />
        }
      />
      <PageBody>
        {tab === "pending" ? (
          batches.length === 0 ? (
            <div className="eg-card">
              <EmptyState icon={CheckCheck} message="لا توجد طلبات عمل إضافي بانتظار الاعتماد"
                description="الطلبات بتوصل هنا لما السكرتارية تعلّم «عمل إضافي» في صفحة الحضور وتحفظ." />
            </div>
          ) : batches.map(b => {
            const e = editsFor(b.key);
            const { approve, reject } = planFor(b);
            const inBatch = new Set([...b.requests.map(r => r.tech_id), ...e.added]);
            const requesters = Array.from(new Set(b.requests.map(r => r.requested_by).filter(Boolean) as string[]))
              .map(id => userNames[id] ?? "—");
            const lastAt = b.requests.map(r => r.requested_at).filter(Boolean).sort().pop() ?? null;
            const deptOrder = [b.dept, ...Array.from(techsByDept.keys()).filter(d => d !== b.dept).sort()];
            const isBusy = busy === b.key || busy === "all";
            return (
              <div key={b.key} className="eg-card overflow-hidden !p-0">
                <div className="border-b border-border/60 p-4">
                  <SectionHeader
                    title={<>
                      {fmtDate(b.date)}
                      <span className="eg-chip text-[11px]">{deptLabel(b.dept === NO_DEPT ? null : b.dept)}</span>
                    </>}
                    description={[
                      requesters.length ? `طلب: ${requesters.join("، ")}` : null,
                      lastAt ? fmtTime(lastAt) : null,
                    ].filter(Boolean).join(" · ")}
                    actions={
                      <button type="button" onClick={() => approveBatch(b)} disabled={!!busy || approve.length + reject.length === 0}
                        className="eg-btn-success eg-btn-sm">
                        {busy === b.key ? <Spinner className="size-3.5" /> : <Check className="size-3.5" />}
                        اعتماد ({approve.length}{reject.length ? ` · رفض ${reject.length}` : ""})
                      </button>
                    }
                  />
                </div>
                <div className="overflow-x-auto">
                  <table className="eg-table eg-table-compact min-w-[520px]">
                    <thead>
                      <tr>
                        <th>الفني</th>
                        <th className="w-40">الحالة</th>
                        <th className="w-28 text-center">إجراء</th>
                      </tr>
                    </thead>
                    <tbody>
                      {b.requests.map(r => {
                        const t = techById.get(r.tech_id);
                        const removed = e.removed.includes(r.tech_id);
                        return (
                          <tr key={r.tech_id} className={cn(removed && "bg-danger/[0.05]")}>
                            <td>
                              <div className={cn("font-medium text-text", removed && "line-through opacity-60")}>{nameOf(r.tech_id)}</div>
                              {t?.route && <div className="text-[11px] text-subtext">{t.route}</div>}
                            </td>
                            <td>
                              {removed
                                ? <Badge label="سيُرفض" tone="danger" />
                                : <Badge label="طلب السكرتارية" tone="warning" />}
                            </td>
                            <td className="text-center">
                              <button type="button" disabled={isBusy} onClick={() => toggleRemove(b.key, r.tech_id)}
                                className={removed ? "eg-btn-ghost eg-btn-sm" : "eg-btn-subtle eg-btn-sm text-danger"}>
                                {removed ? <><Undo2 className="size-3.5" />تراجع</> : <><X className="size-3.5" />استبعاد</>}
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                      {e.added.filter(id => !b.requests.some(r => r.tech_id === id)).map(id => {
                        const t = techById.get(id);
                        return (
                          <tr key={`add-${id}`} className="bg-success/[0.05]">
                            <td>
                              <div className="font-medium text-text">{nameOf(id)}</div>
                              <div className="text-[11px] text-subtext">
                                {[t?.department && t.department !== b.dept ? deptLabel(t.department) : null, t?.route].filter(Boolean).join(" · ")}
                              </div>
                            </td>
                            <td><Badge label="إضافة المدير" tone="success" /></td>
                            <td className="text-center">
                              <button type="button" disabled={isBusy} onClick={() => removeAdded(b.key, id)}
                                className="eg-btn-subtle eg-btn-sm text-danger">
                                <X className="size-3.5" />إزالة
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <div className="flex flex-wrap items-center gap-2 border-t border-border/60 p-3">
                  <select value={addPick[b.key] ?? ""} disabled={isBusy}
                    onChange={ev => setAddPick(p => ({ ...p, [b.key]: ev.target.value }))}
                    aria-label="إضافة فني" className="eg-select eg-input-sm w-64">
                    <option value="">— إضافة فني —</option>
                    {deptOrder.map(d => {
                      const list = (techsByDept.get(d) ?? []).filter(t => !inBatch.has(t.id));
                      if (list.length === 0) return null;
                      return (
                        <optgroup key={d} label={deptLabel(d === NO_DEPT ? null : d)}>
                          {list.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                        </optgroup>
                      );
                    })}
                  </select>
                  <button type="button" onClick={() => addTech(b)} disabled={isBusy || !addPick[b.key]} className="eg-btn-ghost eg-btn-sm">
                    <UserPlus className="size-3.5" />إضافة
                  </button>
                </div>
              </div>
            );
          })
        ) : (
          <div className="eg-card overflow-hidden !p-0">
            {history.length === 0 ? (
              <EmptyState icon={History} message="لا توجد قرارات في آخر 30 يوم" />
            ) : (
              <div className="overflow-x-auto">
                <table className="eg-table eg-table-compact min-w-[640px]">
                  <thead>
                    <tr>
                      <th>التاريخ</th>
                      <th>الفني</th>
                      <th>القسم</th>
                      <th>القرار</th>
                      <th>وقت القرار</th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.map(h => (
                      <tr key={`${h.tech_id}-${h.date}-${h.decided_at}`}>
                        <td className="whitespace-nowrap">{h.date}</td>
                        <td className="font-medium text-text">{nameOf(h.tech_id)}</td>
                        <td>{deptLabel(techById.get(h.tech_id)?.department ?? null)}</td>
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
        )}
      </PageBody>
    </Page>
  );
}
