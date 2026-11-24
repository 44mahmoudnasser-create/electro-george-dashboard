"use client";
import { useState } from "react";
import { supabase } from "@/lib/supabase";
import { useToast } from "@/components/ui/Toast";
import { Page, PageHeader, PageBody } from "@/components/ui/Page";
import { deptLabel } from "@/lib/roles";
import { Building2 } from "lucide-react";

type Secretary = { id: string; email: string; full_name: string | null; department: string | null; home_department: string | null };
type Dept = { code: string; name_ar: string };

export default function UsersAccessClient({ secretaries, departments, initialLinks }: {
  secretaries: Secretary[]; departments: Dept[]; initialLinks: string[];
}) {
  const toast = useToast();
  const [links, setLinks] = useState<Set<string>>(new Set(initialLinks));
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const has = (userId: string, dept: string) => links.has(`${userId}:${dept}`);

  const toggle = async (s: Secretary, dept: string) => {
    const key = `${s.id}:${dept}`;
    const on = has(s.id, dept);
    setBusyKey(key);
    const { error } = on
      ? await supabase.from("user_departments").delete().eq("user_id", s.id).eq("department", dept)
      : await supabase.from("user_departments").insert({ user_id: s.id, department: dept });
    setBusyKey(null);
    if (error) { toast.error(error.message); return; }
    setLinks(prev => {
      const n = new Set(prev);
      on ? n.delete(key) : n.add(key);
      return n;
    });
  };

  return (
    <Page width="6xl">
      <PageHeader
        title="أقسام السكرتارية"
        icon={Building2}
        subtitle="حدِّد الأقسام التي يمكن لكل سكرتير العمل فيها. القسم الأساسي مسموح دائماً."
      />
      <PageBody>
        {secretaries.length === 0 ? (
          <div className="eg-card p-6 text-center text-sm text-subtext">لا يوجد سكرتيرون مسجَّلون</div>
        ) : (
          <div className="eg-card !p-0 overflow-x-auto">
            <table className="w-full border-separate border-spacing-0 text-xs">
              <thead>
                <tr>
                  <th className="sticky right-0 border-b border-border bg-card px-3 py-2 text-right text-[11px] font-semibold text-subtext">السكرتير</th>
                  {departments.map(d => (
                    <th key={d.code} className="border-b border-border bg-card px-2 py-2 text-center text-[11px] font-semibold text-subtext">
                      {d.name_ar}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {secretaries.map(s => (
                  <tr key={s.id} className="hover:bg-accent/[0.04]">
                    <td className="sticky right-0 border-b border-border/40 bg-card px-3 py-2">
                      <div className="font-medium text-text">{s.full_name || s.email}</div>
                      <div className="text-[10px] text-subtext" dir="ltr">{s.email}</div>
                    </td>
                    {departments.map(d => {
                      const isHome = s.home_department === d.code;
                      const key = `${s.id}:${d.code}`;
                      return (
                        <td key={d.code} className="border-b border-border/40 px-2 py-2 text-center">
                          {isHome ? (
                            <span className="text-[10px] text-subtext" title="القسم الأساسي">أساسي</span>
                          ) : (
                            <input
                              type="checkbox"
                              aria-label={`${s.full_name || s.email} — ${deptLabel(d.code)}`}
                              checked={has(s.id, d.code)}
                              disabled={busyKey === key}
                              onChange={() => toggle(s, d.code)}
                              className="size-4 cursor-pointer accent-accent-solid disabled:opacity-50"
                            />
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </PageBody>
    </Page>
  );
}
