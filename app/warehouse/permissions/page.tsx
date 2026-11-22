import { redirect } from "next/navigation";
import AppShell from "@/components/layout/AppShell";
import { getUserRole } from "@/lib/get-role";
import { createSupabaseServerClient } from "@/lib/supabase-server";
import { WH_PERMISSION, WH_ROLES } from "@/lib/warehouse/permissions";
import { loadWhPerms } from "@/lib/warehouse/perms.server";
import PermissionsClient from "./PermissionsClient";
export const dynamic = "force-dynamic";

export default async function WarehousePermissionsPage() {
  const { user, role } = await getUserRole();
  if (!user) redirect("/login");
  const perms = await loadWhPerms(role);
  if (!perms.has(WH_PERMISSION.managePermissions)) redirect("/warehouse");

  const supabase = createSupabaseServerClient();
  const { data } = await supabase.from("wh_role_permissions").select("role, permission");
  const granted = (data ?? []).map(r => `${r.role}:${r.permission}`);
  const { data: users } = await supabase.from("app_users").select("id, email, full_name, department, role").order("email");

  return (
    <AppShell role={role}>
      <PermissionsClient
        roles={[...WH_ROLES]}
        initialGranted={granted}
        currentRole={role}
        users={(users ?? []).map(u => ({ id: u.id, email: u.email, name: u.full_name, department: u.department, role: u.role }))}
      />
    </AppShell>
  );
}
