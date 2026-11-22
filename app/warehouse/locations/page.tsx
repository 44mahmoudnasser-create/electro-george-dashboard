import { redirect } from "next/navigation";
import AppShell from "@/components/layout/AppShell";
import { getUserRole } from "@/lib/get-role";
import { createSupabaseServerClient } from "@/lib/supabase-server";
import { WH_PERMISSION } from "@/lib/warehouse/permissions";
import { loadWhPerms } from "@/lib/warehouse/perms.server";
import LocationsClient, { type WhLocation } from "./LocationsClient";
export const dynamic = "force-dynamic";

export default async function WarehouseLocationsPage() {
  const { user, role } = await getUserRole();
  if (!user) redirect("/login");
  const perms = await loadWhPerms(role);
  if (!perms.has(WH_PERMISSION.viewInventory)) redirect("/dashboard");

  const supabase = createSupabaseServerClient();
  const { data: locations } = await supabase
    .from("wh_locations")
    .select("id, code, name, level, status, capacity")
    .order("code");

  return (
    <AppShell role={role}>
      <LocationsClient
        initialLocations={(locations ?? []) as WhLocation[]}
        canManage={perms.has(WH_PERMISSION.manageMaster)}
      />
    </AppShell>
  );
}
