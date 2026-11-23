"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { deptLabel } from "@/lib/roles";
import { useToast } from "@/components/ui/Toast";

export default function ChooseDeptClient({ allowed }: { allowed: string[] }) {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);

  const choose = async (dept: string) => {
    if (busy) return;
    setBusy(dept);
    try {
      const res = await fetch("/api/choose-department", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dept }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) { toast.error(json.error ?? "تعذّر الاختيار"); setBusy(null); return; }
      router.replace("/dashboard");
    } catch {
      toast.error("تعذّر الاتصال، حاول تاني");
      setBusy(null);
    }
  };

  return (
    <main className="grid min-h-dvh place-items-center bg-bg px-4 py-10">
      <section className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-pop">
        <h1 className="text-lg font-bold text-text">اختار القسم</h1>
        <p className="mt-1 text-sm text-subtext">
          {allowed.length > 0
            ? "هتشتغل على القسم ده لحد ما تسجل خروج. لو عايز تغيّر، سجل خروج وادخل تاني."
            : "مفيش أقسام متاحة ليك دلوقتي. كلم المدير عشان يضيفلك قسم."}
        </p>

        {allowed.length > 0 && (
          <div className="mt-5 grid gap-2">
            {allowed.map(d => (
              <button
                key={d}
                type="button"
                onClick={() => choose(d)}
                disabled={busy !== null}
                className="flex h-12 items-center justify-between rounded-xl border border-border px-4 text-start text-sm font-medium text-text transition-colors hover:border-accent hover:bg-accent/5 disabled:opacity-60"
              >
                <span>{deptLabel(d)}</span>
                {busy === d && <span className="text-xs text-subtext">جاري الفتح...</span>}
              </button>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
