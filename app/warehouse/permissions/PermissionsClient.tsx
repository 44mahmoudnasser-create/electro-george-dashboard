"use client";
import { useMemo, useState } from "react";
import { useToast } from "@/components/ui/Toast";
import { Page, PageHeader, PageBody } from "@/components/ui/Page";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { WH_PERMISSION_LABELS } from "@/lib/warehouse/permissions";
import { roleLabel, deptLabel } from "@/lib/roles";
import { cn } from "@/lib/utils";
import { ShieldCheck, Users } from "lucide-react";

export type PermUser = { id: string; email: string; name: string | null; department: string | null; role: string };

// تجميع الصلاحيات في مجموعات عشان الشاشة تبقى أوضح
const GROUPS: { title: string; keys: string[] }[] = [
  { title: "المخزون", keys: ["view_inventory", "manage_master"] },
  { title: "الاستلام والصرف", keys: ["receive", "request_create", "request_review", "issue"] },
  { title: "التحويل والمرتجعات", keys: ["transfer", "return_create", "return_verify"] },
  { title: "الأسعار والإدارة", keys: ["view_prices", "manage_permissions"] },
];

export default function PermissionsClient({ roles, initialGranted, currentRole, users }: {
  roles: string[]; initialGranted: string[]; currentRole: string; users: PermUser[];
}) {
  const toast = useToast();
  const confirm = useConfirm();
  const [granted, setGranted] = useState<Set<string>>(new Set(initialGranted));
  const [busy, setBusy] = useState<string | null>(null);

  const usersByRole = useMemo(() => {
    const map = new Map<string, PermUser[]>();
    for (const u of users) map.set(u.role, [...(map.get(u.role) ?? []), u]);
    return map;
  }, [users]);

  const keyOf = (role: string, perm: string) => `${role}:${perm}`;
  const grantedCount = (role: string) => Array.from(granted).filter(k => k.startsWith(`${role}:`)).length;

  const toggle = async (role: string, perm: string) => {
    const k = keyOf(role, perm);
    if (busy) return;
    const next = !granted.has(k);
    const label = WH_PERMISSION_LABELS[perm]?.label ?? perm;
    const ok = await confirm({
      title: next ? "منح الصلاحية؟" : "سحب الصلاحية؟",
      message: <>{next ? "هتتمنح" : "هتتسحب"} صلاحية <span className="font-semibold text-text">{label}</span> من دور <span className="font-semibold text-text">{roleLabel(role)}</span>. التغيير بيسري فوراً على كل المستخدمين في الدور ده.</>,
      confirmText: next ? "منح" : "سحب",
      tone: next ? undefined : "danger",
    });
    if (!ok) return;

    setBusy(k);
    const res = await fetch("/api/warehouse/permissions", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role, permission: perm, granted: next }),
    });
    const json = await res.json();
    setBusy(null);
    if (!res.ok) { toast.error(json.error ?? "تعذّر الحفظ"); return; }
    setGranted(prev => {
      const n = new Set(prev);
      next ? n.add(k) : n.delete(k);
      return n;
    });
    toast.success("تم حفظ التغيير");
  };

  return (
    <Page width="6xl">
      <PageHeader
        title="صلاحيات المخزن"
        icon={ShieldCheck}
        subtitle="حدد اللي كل دور يقدر يعمله في المخزن. أي تغيير بيسري فوراً."
      />
      <PageBody>
        <div className="eg-card !p-0 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[960px] border-separate border-spacing-0 text-sm">
              <thead>
                <tr>
                  <th className="sticky right-0 z-10 w-64 bg-card2 px-4 py-3 text-right align-bottom text-xs font-semibold text-subtext">
                    الصلاحية
                  </th>
                  {roles.map(r => {
                    const roleUsers = usersByRole.get(r) ?? [];
                    return (
                      <th key={r} className="w-44 min-w-[11rem] border-r border-border/60 bg-card2 px-3 py-2.5 text-right align-top">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="font-semibold text-text">{roleLabel(r)}</div>
                            <div className="font-mono text-[11px] text-muted">{r}</div>
                          </div>
                          <span className="rounded-full bg-accent/15 px-2 py-0.5 text-[11px] font-semibold text-accent tabular-nums">
                            {grantedCount(r)} صلاحية
                          </span>
                        </div>
                        <div className="mt-3 border-t border-border/50 pt-2">
                          <div className="mb-1.5 flex items-center gap-1 text-[11px] text-subtext">
                            <Users className="size-3" />
                            <span className="tabular-nums">{roleUsers.length} مستخدم</span>
                          </div>
                          {roleUsers.length === 0 ? (
                            <div className="text-[11px] text-muted">مفيش مستخدمين بالدور ده</div>
                          ) : (
                            <div className="flex max-h-20 flex-wrap gap-1 overflow-y-auto pr-0.5">
                              {roleUsers.map(u => (
                                <span key={u.id} title={`${u.email}${u.department ? " — " + deptLabel(u.department) : ""}`}
                                  className="max-w-full truncate rounded-md bg-card2 px-1.5 py-0.5 text-[11px] text-text">
                                  {u.name || u.email.split("@")[0]}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {GROUPS.map(group => (
                  <Section key={group.title} title={group.title} colSpan={roles.length + 1}>
                    {group.keys.map(perm => {
                      const info = WH_PERMISSION_LABELS[perm];
                      if (!info) return null;
                      return (
                        <tr key={perm} className="group hover:bg-card2/40">
                          <td className="sticky right-0 z-[1] border-t border-border/50 bg-card px-4 py-3 align-top group-hover:bg-card2">
                            <div className="font-medium text-text">{info.label}</div>
                            <div className="mt-0.5 text-xs text-subtext">{info.description}</div>
                          </td>
                          {roles.map(r => {
                            const k = keyOf(r, perm);
                            const isSelfLock = perm === "manage_permissions" && r === currentRole;
                            const on = granted.has(k);
                            return (
                              <td key={r} className="border-r border-t border-border/50 px-4 py-3 text-center align-middle">
                                <button
                                  type="button"
                                  role="switch"
                                  aria-checked={on}
                                  aria-label={`${info.label} — ${roleLabel(r)}`}
                                  disabled={busy === k || isSelfLock}
                                  title={isSelfLock ? "مش هينفع تسحب الصلاحية دي من دورك انت" : undefined}
                                  onClick={() => toggle(r, perm)}
                                  className={cn(
                                    "relative inline-flex h-5 w-9 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 disabled:cursor-not-allowed disabled:opacity-50",
                                    on ? "bg-accent-solid" : "bg-border",
                                  )}
                                >
                                  <span className={cn(
                                    "inline-block size-4 transform rounded-full bg-white shadow transition-transform",
                                    on ? "translate-x-[1.1rem]" : "translate-x-0.5",
                                  )} />
                                </button>
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                  </Section>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <p className="mt-3 text-xs text-subtext">
          ده بيتحكم في صلاحيات المخزن بس. صلاحيات باقي الأقسام (الطلبات والأوامر والحضور) لسه متظبطة من السيستم نفسه.
        </p>
      </PageBody>
    </Page>
  );
}

function Section({ title, colSpan, children }: { title: string; colSpan: number; children: React.ReactNode }) {
  return (
    <>
      <tr>
        <td colSpan={colSpan} className="bg-bg/60 px-4 py-2 text-xs font-semibold text-subtext">{title}</td>
      </tr>
      {children}
    </>
  );
}
