"use client";
import { useMemo, useState } from "react";
import { useToast } from "@/components/ui/Toast";
import { Page, PageHeader, PageBody } from "@/components/ui/Page";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { WH_PERMISSION_LABELS } from "@/lib/warehouse/permissions";
import { roleLabel, deptLabel, initials } from "@/lib/roles";
import { cn } from "@/lib/utils";
import { ShieldCheck, ChevronDown, Search, Copy } from "lucide-react";

export type PermUser = { id: string; email: string; name: string | null; department: string | null; role: string };

// مجموعات الصلاحيات (بتتفتح وتتقفل)
const GROUPS: { title: string; keys: string[] }[] = [
  { title: "المخزون", keys: ["view_inventory", "manage_master"] },
  { title: "الاستلام والصرف", keys: ["receive", "request_create", "request_review", "issue"] },
  { title: "التحويل والمرتجعات", keys: ["transfer", "return_create", "return_verify"] },
  { title: "الأسعار والإدارة", keys: ["view_prices", "manage_permissions"] },
];

// لون مميز لكل دور (بيظهر في شريط أعلى العمود بس)
const PALETTE = ["#10b981", "#3b82f6", "#f59e0b", "#8b5cf6", "#06b6d4", "#f43f5e", "#84cc16", "#a855f7", "#64748b"];
const SHOWN_AVATARS = 3;

type Change = { role: string; perm: string; granted: boolean };

export default function PermissionsClient({ roles, initialGranted, currentRole, users }: {
  roles: string[]; initialGranted: string[]; currentRole: string; users: PermUser[];
}) {
  const toast = useToast();
  const confirm = useConfirm();
  const [granted, setGranted] = useState<Set<string>>(new Set(initialGranted));
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState("");
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [copyFrom, setCopyFrom] = useState(roles[0] ?? "");
  const [copyTo, setCopyTo] = useState(roles[1] ?? "");

  const usersByRole = useMemo(() => {
    const map = new Map<string, PermUser[]>();
    for (const u of users) map.set(u.role, [...(map.get(u.role) ?? []), u]);
    return map;
  }, [users]);

  const has = (role: string, perm: string) => granted.has(`${role}:${perm}`);
  const countOf = (role: string) => Array.from(granted).filter(k => k.startsWith(`${role}:`)).length;
  const colorOf = (role: string) => PALETTE[roles.indexOf(role) % PALETTE.length];
  const isLocked = (role: string, perm: string) => perm === "manage_permissions" && role === currentRole;

  const allPerms = GROUPS.flatMap(g => g.keys);

  // تطبيق مجموعة تغييرات على التوالي، مع تأكيد واحد قبلها
  const applyChanges = async (changes: Change[], title: string) => {
    const safe = changes.filter(c => !(isLocked(c.role, c.perm) && !c.granted));
    if (safe.length === 0) { toast.success("مفيش تغييرات تتطبق"); return; }
    const ok = await confirm({
      title,
      message: `هيتعدّل ${safe.length} صلاحية. التغيير بيسري فوراً على كل المستخدمين في الأدوار دي.`,
      confirmText: "تأكيد",
      tone: safe.some(c => !c.granted) ? "danger" : undefined,
    });
    if (!ok) return;

    setBusy(true);
    let done = 0;
    for (const c of safe) {
      const res = await fetch("/api/warehouse/permissions", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: c.role, permission: c.perm, granted: c.granted }),
      });
      const json = await res.json();
      if (!res.ok) { toast.error(json.error ?? "تعذّر الحفظ"); break; }
      done++;
      setGranted(prev => {
        const n = new Set(prev);
        const key = `${c.role}:${c.perm}`;
        c.granted ? n.add(key) : n.delete(key);
        return n;
      });
    }
    setBusy(false);
    if (done > 0) toast.success(`تم حفظ ${done} تغيير`);
  };

  const toggle = (role: string, perm: string) =>
    applyChanges([{ role, perm, granted: !has(role, perm) }], has(role, perm) ? "سحب الصلاحية؟" : "منح الصلاحية؟");

  const setAllFor = (role: string, on: boolean) =>
    applyChanges(
      allPerms.filter(p => has(role, p) !== on).map(p => ({ role, perm: p, granted: on })),
      on ? `تفعيل كل صلاحيات ${roleLabel(role)}؟` : `تعطيل كل صلاحيات ${roleLabel(role)}؟`,
    );

  const copyPermissions = () => {
    if (!copyFrom || !copyTo || copyFrom === copyTo) { toast.error("اختار دورين مختلفين"); return; }
    const changes = allPerms
      .filter(p => has(copyFrom, p) !== has(copyTo, p))
      .map(p => ({ role: copyTo, perm: p, granted: has(copyFrom, p) }));
    applyChanges(changes, `نسخ صلاحيات ${roleLabel(copyFrom)} إلى ${roleLabel(copyTo)}؟`);
  };

  const q = query.trim().toLowerCase();
  const visibleGroups = GROUPS
    .map(g => ({
      ...g,
      keys: g.keys.filter(k => {
        const info = WH_PERMISSION_LABELS[k];
        return !q || !info || info.label.toLowerCase().includes(q) || info.description.toLowerCase().includes(q) || k.includes(q);
      }),
    }))
    .filter(g => g.keys.length > 0);

  return (
    <Page width="6xl">
      <PageHeader
        title="صلاحيات المخزن"
        icon={ShieldCheck}
        subtitle="حدد اللي كل دور يقدر يعمله في المخزن. أي تغيير بيسري فوراً."
      />
      <PageBody>
        {/* شريط الأدوات: بحث + نسخ صلاحيات بين الأدوار */}
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <div className="relative w-full max-w-xs">
            <Search aria-hidden className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
            <input value={query} onChange={e => setQuery(e.target.value)} placeholder="ابحث عن صلاحية"
              aria-label="ابحث عن صلاحية" className="eg-input h-9 pr-9" />
          </div>
          <div className="ms-auto flex flex-wrap items-center gap-2 text-sm">
            <Copy aria-hidden className="size-4 text-subtext" />
            <span className="text-subtext">نسخ من</span>
            <select value={copyFrom} onChange={e => setCopyFrom(e.target.value)} aria-label="الدور المصدر" className="eg-select h-9 w-auto">
              {roles.map(r => <option key={r} value={r}>{roleLabel(r)}</option>)}
            </select>
            <span className="text-subtext">إلى</span>
            <select value={copyTo} onChange={e => setCopyTo(e.target.value)} aria-label="الدور الهدف" className="eg-select h-9 w-auto">
              {roles.map(r => <option key={r} value={r}>{roleLabel(r)}</option>)}
            </select>
            <button type="button" onClick={copyPermissions} disabled={busy} className="eg-btn-ghost eg-btn-sm h-9">نسخ الصلاحيات</button>
          </div>
        </div>

        <div className="eg-card !p-0 overflow-hidden">
          <div className="max-h-[70vh] overflow-auto">
            <table className="w-full min-w-[900px] border-separate border-spacing-0 text-sm">
              <thead className="sticky top-0 z-20">
                <tr>
                  <th className="sticky right-0 z-30 w-72 border-b border-border bg-card px-4 py-3 text-right text-xs font-semibold uppercase tracking-wide text-subtext">
                    الصلاحية
                  </th>
                  {roles.map(r => {
                    const roleUsers = usersByRole.get(r) ?? [];
                    const shown = roleUsers.slice(0, SHOWN_AVATARS);
                    const extra = roleUsers.length - shown.length;
                    return (
                      <th key={r} className="w-44 min-w-[11rem] border-b border-border bg-card px-3 py-3 text-right align-top"
                        style={{ boxShadow: `inset 0 3px 0 ${colorOf(r)}` }}>
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="truncate font-semibold text-text">{roleLabel(r)}</div>
                            <div className="font-mono text-[11px] text-muted">{r}</div>
                          </div>
                          <span className="shrink-0 rounded-md bg-card2 px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-subtext"
                            title="عدد الصلاحيات المفعلة">{countOf(r)}/{allPerms.length}</span>
                        </div>
                        <div className="mt-2 flex items-center -space-x-1.5" title={roleUsers.map(u => u.name || u.email).join("، ")}>
                          {shown.map(u => (
                            <span key={u.id} title={`${u.name || u.email}${u.department ? " — " + deptLabel(u.department) : ""}`}
                              className="grid size-6 place-items-center rounded-full bg-accent/15 text-[10px] font-semibold text-accent ring-2 ring-card">
                              {initials(u.name, u.email)}
                            </span>
                          ))}
                          {extra > 0 && (
                            <span className="grid size-6 place-items-center rounded-full bg-card2 text-[10px] font-semibold text-subtext ring-2 ring-card">+{extra}</span>
                          )}
                          {roleUsers.length === 0 && <span className="text-[11px] text-muted">مفيش مستخدمين</span>}
                        </div>
                        <div className="mt-2 flex gap-2 text-[11px]">
                          <button type="button" onClick={() => setAllFor(r, true)} disabled={busy}
                            className="text-accent hover:underline disabled:opacity-50">تفعيل الكل</button>
                          <span className="text-muted">·</span>
                          <button type="button" onClick={() => setAllFor(r, false)} disabled={busy}
                            className="text-subtext hover:text-text hover:underline disabled:opacity-50">تعطيل الكل</button>
                        </div>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {visibleGroups.map(group => {
                  const isOpen = !collapsed[group.title];
                  return (
                    <GroupRows key={group.title}>
                      <tr>
                        <td colSpan={roles.length + 1} className="sticky right-0 border-b border-border/60 bg-card2/60 px-4 py-2">
                          <button type="button" aria-expanded={isOpen}
                            onClick={() => setCollapsed(prev => ({ ...prev, [group.title]: isOpen }))}
                            className="flex items-center gap-2 text-xs font-semibold text-subtext hover:text-text">
                            <ChevronDown className={cn("size-4 transition-transform duration-200", !isOpen && "-rotate-90")} />
                            {group.title}
                            <span className="font-normal text-muted">({group.keys.length})</span>
                          </button>
                        </td>
                      </tr>
                      {isOpen && group.keys.map((perm, idx) => {
                        const info = WH_PERMISSION_LABELS[perm];
                        if (!info) return null;
                        return (
                          <tr key={perm} className={cn("group transition-colors hover:bg-accent/[0.04]", idx % 2 === 1 && "bg-card2/25")}>
                            <td className={cn("sticky right-0 z-10 border-b border-border/40 px-4 py-2.5 align-middle",
                              idx % 2 === 1 ? "bg-card2" : "bg-card")}>
                              <div className="font-medium text-text">{info.label}</div>
                              <div className="text-xs text-subtext">{info.description}</div>
                            </td>
                            {roles.map(r => {
                              const on = has(r, perm);
                              const locked = isLocked(r, perm) && on;
                              return (
                                <td key={r} className="border-b border-border/40 px-3 py-2.5 text-center align-middle">
                                  <button
                                    type="button"
                                    role="switch"
                                    aria-checked={on}
                                    aria-label={`${info.label} — ${roleLabel(r)}`}
                                    disabled={busy || locked}
                                    title={locked ? "مش هينفع تسحب الصلاحية دي من دورك انت" : on ? "مفعّلة — اضغط للتعطيل" : "معطّلة — اضغط للتفعيل"}
                                    onClick={() => toggle(r, perm)}
                                    className={cn(
                                      "relative inline-flex h-5 w-9 items-center rounded-full transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 disabled:cursor-not-allowed disabled:opacity-50",
                                      on ? "bg-accent-solid" : "bg-border hover:bg-muted/60",
                                    )}
                                  >
                                    <span className={cn(
                                      "inline-block size-4 transform rounded-full bg-white shadow transition-transform duration-200",
                                      on ? "translate-x-[1.1rem]" : "translate-x-0.5",
                                    )} />
                                  </button>
                                </td>
                              );
                            })}
                          </tr>
                        );
                      })}
                    </GroupRows>
                  );
                })}
                {visibleGroups.length === 0 && (
                  <tr>
                    <td colSpan={roles.length + 1} className="px-4 py-10 text-center text-sm text-subtext">مفيش صلاحيات بالبحث ده</td>
                  </tr>
                )}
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

// wrapper بسيط عشان الـ fragment يبقى مع key
function GroupRows({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
