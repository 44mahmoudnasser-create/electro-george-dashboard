import { redirect } from "next/navigation";
import AppShell from "@/components/layout/AppShell";
import { getUserRole } from "@/lib/get-role";
import { createSupabaseServerClient } from "@/lib/supabase-server";
import { whCan, WH_PERMISSION, WH_ROLES } from "@/lib/warehouse/permissions";
import PermissionsClient from "./PermissionsClient";
export const dynamic = "force-dynamic";

export default async function WarehousePermissionsPage() {
  const { user, role } = await getUserRole();
  if (!user) redirect("/login");
  if (!whCan(role, WH_PERMISSION.managePermissions)) redirect("/warehouse");

  const supabase = createSupabaseServerClient();
  const { data } = await supabase.from("wh_role_permissions").select("role, permission");
  const granted = (data ?? []).map(r => `${r.role}:${r.permission}`);

  return (
    <AppShell role={role}>
      <PermissionsClient roles={[...WH_ROLES]} initialGranted={granted} currentRole={role} />
    </AppShell>
  );
}
