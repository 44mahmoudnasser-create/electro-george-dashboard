"use client";
import { useState } from "react";
import { useToast } from "@/components/ui/Toast";
import { Page, PageHeader, PageBody } from "@/components/ui/Page";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { WH_PERMISSION_LABELS } from "@/lib/warehouse/permissions";
import { roleLabel } from "@/lib/roles";
import { ShieldCheck } from "lucide-react";

export default function PermissionsClient({ roles, initialGranted, currentRole }: {
  roles: string[]; initialGranted: string[]; currentRole: string;
}) {
  const toast = useToast();
  const confirm = useConfirm();
  const [granted, setGranted] = useState<Set<string>>(new Set(initialGranted));
  const [busy, setBusy] = useState<string | null>(null);

  const keyOf = (role: string, perm: string) => `${role}:${perm}`;

  const toggle = async (role: string, perm: string) => {
    const k = keyOf(role, perm);
    if (busy) return;
    const next = !granted.has(k);
    const label = WH_PERMISSION_LABELS[perm]?.label ?? perm;
    const ok = await confirm({
      title: next ? "منح الصلاحية؟" : "سحب الصلاحية؟",
      message: <>{next ? "هيتمنح" : "هتتسحب"} صلاحية <span className="font-semibold text-text">{label}</span> من دور <span className="font-semibold text-text">{roleLabel(role)}</span>. التغيير بيسري فوراً.</>,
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
      <PageHeader title="صلاحيات المخزن" icon={ShieldCheck}
        subtitle="كل دور وإيه اللي مسموحله يعمله في المخزن. التغيير بيتطبق فوراً." />
      <PageBody>
        <div className="eg-card !p-0 overflow-x-auto">
          <table className="eg-table min-w-[640px]">
            <thead>
              <tr>
                <th>الصلاحية</th>
                {roles.map(r => <th key={r} className="w-28 text-center">{roleLabel(r)}</th>)}
              </tr>
            </thead>
            <tbody>
              {Object.entries(WH_PERMISSION_LABELS).map(([perm, info]) => (
                <tr key={perm}>
                  <td>
                    <div className="font-medium text-text">{info.label}</div>
                    <div className="text-xs text-subtext">{info.description}</div>
                  </td>
                  {roles.map(r => {
                    const k = keyOf(r, perm);
                    const isSelfLock = perm === "manage_permissions" && r === currentRole;
                    return (
                      <td key={r} className="text-center">
                        <input type="checkbox" className="size-4 cursor-pointer"
                          checked={granted.has(k)} disabled={busy === k || isSelfLock}
                          onChange={() => toggle(r, perm)}
                          aria-label={`${info.label} — ${roleLabel(r)}`}
                          title={isSelfLock ? "مش هينفع تسحب الصلاحية دي من دورك انت" : undefined} />
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-xs text-subtext">
          ده بيتحكم في صلاحيات المخزن بس. صلاحيات باقي الأقسام (الطلبات والأوامر والحضور) لسه متظبطة من السيستم نفسه.
        </p>
      </PageBody>
    </Page>
  );
}
