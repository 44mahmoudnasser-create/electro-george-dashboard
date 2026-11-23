import { redirect } from "next/navigation";
import AppShell from "@/components/layout/AppShell";
import { getUserRole } from "@/lib/get-role";
import { createSupabaseServerClient } from "@/lib/supabase-server";
import UsersAccessClient from "./UsersAccessClient";
export const dynamic = "force-dynamic";

// صلاحيات الأقسام للسكرتارية: المدير بس
export default async function UsersAccessPage() {
  const { user, role } = await getUserRole();
  if (!user) redirect("/login");
  if (role !== "manager") redirect("/dashboard");

  const supabase = createSupabaseServerClient();
  const [{ data: secretaries }, { data: departments }, { data: links }] = await Promise.all([
    supabase.from("app_users").select("id, email, full_name, department, home_department").eq("role", "secretary").order("email"),
    supabase.from("departments").select("code, name_ar").order("sort_no"),
    supabase.from("user_departments").select("user_id, department"),
  ]);

  return (
    <AppShell role={role}>
      <UsersAccessClient
        secretaries={secretaries ?? []}
        departments={departments ?? []}
        initialLinks={(links ?? []).map(l => `${l.user_id}:${l.department}`)}
      />
    </AppShell>
  );
}
