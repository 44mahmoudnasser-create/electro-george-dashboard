import { redirect } from "next/navigation";
import AppShell from "@/components/layout/AppShell";
import { getUserRole } from "@/lib/get-role";
import { WH_PERMISSION } from "@/lib/warehouse/permissions";
import { loadWhPerms } from "@/lib/warehouse/perms.server";
import ImportClient from "./ImportClient";
export const dynamic = "force-dynamic";

export default async function WarehouseImportPage() {
  const { user, role } = await getUserRole();
  if (!user) redirect("/login");
  const perms = await loadWhPerms(role);
  if (!perms.has(WH_PERMISSION.manageMaster) || !perms.has(WH_PERMISSION.receive)) redirect("/warehouse");

  return (
    <AppShell role={role}>
      <ImportClient />
    </AppShell>
  );
}
