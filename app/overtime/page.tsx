import { createSupabaseServerClient } from "@/lib/supabase-server";
import { getUserRole } from "@/lib/get-role";
import { redirect } from "next/navigation";
import AppShell from "@/components/layout/AppShell";
import OvertimeClient from "./OvertimeClient";
export const dynamic = "force-dynamic";

// اعتماد العمل الإضافي: للمدير بس. الصفحة بتشتغل على يوم واحد (?date=YYYY-MM-DD)
export default async function OvertimePage({ searchParams }: { searchParams: { date?: string } }) {
  const supabase = createSupabaseServerClient();
  const { user, role } = await getUserRole();
  if (!user) redirect("/login");
  if (role !== "manager") redirect("/dashboard");

  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();

  const [pending, history, techs, users] = await Promise.all([
    supabase.from("overtime").select("date").eq("status", "pending").limit(5000),
    supabase.from("overtime")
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

  const requested = /^\d{4}-\d{2}-\d{2}$/.test(searchParams.date ?? "") ? searchParams.date! : null;
  const todayStr = new Date().toISOString().split("T")[0];

  return (
    <AppShell role={role}>
      <OvertimeClient
        initialDate={requested ?? todayStr}
        pendingDays={pendingDays}
        initialHistory={(history.data ?? []) as any[]}
        technicians={(techs.data ?? []) as any[]}
        userNames={userNames}
      />
    </AppShell>
  );
}
