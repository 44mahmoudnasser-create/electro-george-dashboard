"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { deptLabel } from "@/lib/roles";
import { useToast } from "@/components/ui/Toast";
import { cn } from "@/lib/utils";

// اختيار القسم الحالي للسكرتير من الأقسام المسموحة ليه بس.
// الحماية الحقيقية في الداتا بيز: switch_department بترفض أي قسم مش مسموح.
export default function DeptSwitcher({ role, current, collapsed }: {
  role: string; current: string | null; collapsed?: boolean;
}) {
  const router = useRouter();
  const toast = useToast();
  const [allowed, setAllowed] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (role !== "secretary") return;
    supabase.rpc("my_allowed_departments").then(({ data, error }) => {
      if (error) return;
      setAllowed((data as string[] | null) ?? []);
    });
  }, [role]);

  if (role !== "secretary" || allowed.length < 2 || collapsed) return null;

  const switchTo = async (dept: string) => {
    if (dept === current || busy) return;
    setBusy(true);
    const { error } = await supabase.rpc("switch_department", { p_dept: dept });
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    toast.success(`القسم الحالي: ${deptLabel(dept)}`);
    router.refresh();
  };

  return (
    <div className="border-t border-border/60 px-3 pb-2 pt-3" role="group" aria-label="القسم الحالي">
      <p className="mb-1.5 px-1 text-[11px] font-semibold text-subtext">القسم الحالي</p>
      <div className="flex flex-col gap-1">
        {allowed.map(d => (
          <button
            key={d}
            type="button"
            onClick={() => switchTo(d)}
            disabled={busy}
            aria-pressed={d === current}
            className={cn(
              "rounded-md px-2.5 py-1.5 text-start text-[12px] transition-colors disabled:opacity-60",
              d === current ? "bg-accent/15 font-semibold text-accent" : "text-text hover:bg-card2",
            )}
          >
            {deptLabel(d)}
          </button>
        ))}
      </div>
    </div>
  );
}
