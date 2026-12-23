import { createSupabaseServerClient } from "@/lib/supabase-server";
import { getUserRole } from "@/lib/get-role";
import { redirect } from "next/navigation";
import AppShell from "@/components/layout/AppShell";
import OvertimeClient, { type ApprovalKind } from "./OvertimeClient";
export const dynamic = "force-dynamic";

// اعتماد العمل الإضافي والبيات: للمدير، وقسم النقل بيشوف بس.
// الصفحة بتشتغل على يوم واحد (?date=YYYY-MM-DD)، والنوع بـ ?kind=bayat (الافتراضي العمل الإضافي)
export default async function OvertimePage({ searchParams }: { searchParams: { date?: string; kind?: string } }) {
  const supabase = createSupabaseServerClient();
  const { user, role, readOnly } = await getUserRole({ allowTransport: true });
  if (!user) redirect("/login");
  if (role !== "manager" && role !== "transport") redirect("/dashboard");

  const kind: ApprovalKind = searchParams.kind === "bayat" ? "bayat" : "overtime";
  const table = kind === "bayat" ? "bayat" : "overtime";
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();

  const [pending, otherPending, history, techs, users] = await Promise.all([
    supabase.from(table).select("date").eq("status", "pending").limit(5000),
    supabase.from(kind === "bayat" ? "overtime" : "bayat").select("date", { count: "exact", head: true }).eq("status", "pending"),
    supabase.from(table)
      .select("tech_id, date, status, decided_by, decided_at")
      .in("status", ["approved", "rejected"])
      .gte("decided_at", since)
      .order("decided_at", { ascending: false })
      .limit(2000),
    supabase.from("technicians").select("id, name, department, route").order("name"),
    supabase.from("app_users").select("id, full_name, email"),
  ]);
  const err = pending.error ?? history.error ?? techs.error;
  if (err) throw new Error(err.message);

  const userNames: Record<string, string> = Object.fromEntries(
    (users.data ?? []).map(u => [u.id, u.full_name || (u.email ?? "").split("@")[0] || "—"]),
  );

  // الأيام اللي فيها طلبات بانتظار الاعتماد
  const counts = new Map<string, number>();
  (pending.data ?? []).forEach(r => counts.set(r.date, (counts.get(r.date) ?? 0) + 1));
  const pendingDays = Array.from(counts, ([date, count]) => ({ date, count })).sort((a, b) => a.date.localeCompare(b.date));
  const pendingTotal = (pending.data ?? []).length;
  const kindCounts: Record<ApprovalKind, number> = kind === "bayat"
    ? { overtime: otherPending.count ?? 0, bayat: pendingTotal }
    : { overtime: pendingTotal, bayat: otherPending.count ?? 0 };

  const requested = /^\d{4}-\d{2}-\d{2}$/.test(searchParams.date ?? "") ? searchParams.date! : null;
  const todayStr = new Date().toISOString().split("T")[0];

  return (
    <AppShell role={role}>
      <OvertimeClient
        key={kind}
        kind={kind}
        readOnly={readOnly}
        kindCounts={kindCounts}
        initialDate={requested ?? todayStr}
        pendingDays={pendingDays}
        initialHistory={(history.data ?? []) as any[]}
        technicians={(techs.data ?? []) as any[]}
        userNames={userNames}
      />
    </AppShell>
  );
}
