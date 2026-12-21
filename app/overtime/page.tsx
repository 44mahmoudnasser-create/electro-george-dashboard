import { createSupabaseServerClient } from "@/lib/supabase-server";
import { getUserRole } from "@/lib/get-role";
import { redirect } from "next/navigation";
import AppShell from "@/components/layout/AppShell";
import OvertimeClient from "./OvertimeClient";
export const dynamic = "force-dynamic";

// اعتماد العمل الإضافي: للمدير بس
export default async function OvertimePage() {
  const supabase = createSupabaseServerClient();
  const { user, role } = await getUserRole();
  if (!user) redirect("/login");
  if (role !== "manager") redirect("/dashboard");

  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();

  const [pending, history, techs] = await Promise.all([
    supabase.from("overtime")
      .select("tech_id, date, requested_by, requested_at")
      .eq("status", "pending")
      .order("date", { ascending: true })
      .limit(5000),
    supabase.from("overtime")
      .select("tech_id, date, status, decided_by, decided_at")
      .in("status", ["approved", "rejected"])
      .gte("decided_at", since)
      .order("decided_at", { ascending: false })
      .limit(2000),
    supabase.from("technicians").select("id, name, department, route").order("name"),
  ]);
  const err = pending.error ?? history.error ?? techs.error;
  if (err) throw new Error(err.message);

  // أسماء اللي طلبوا أو اعتمدوا
  const userIds = Array.from(new Set([
    ...(pending.data ?? []).map(r => r.requested_by),
    ...(history.data ?? []).map(r => r.decided_by),
  ].filter(Boolean))) as string[];
  const { data: users } = userIds.length
    ? await supabase.from("app_users").select("id, full_name, email").in("id", userIds)
    : { data: [] as { id: string; full_name: string | null; email: string | null }[] };
  const userNames: Record<string, string> = Object.fromEntries(
    (users ?? []).map(u => [u.id, u.full_name || (u.email ?? "").split("@")[0] || "—"]),
  );

  return (
    <AppShell role={role}>
      <OvertimeClient
        initialPending={(pending.data ?? []) as any[]}
        initialHistory={(history.data ?? []) as any[]}
        technicians={(techs.data ?? []) as any[]}
        userNames={userNames}
      />
    </AppShell>
  );
}
