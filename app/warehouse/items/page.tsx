import { redirect } from "next/navigation";
import AppShell from "@/components/layout/AppShell";
import { getUserRole } from "@/lib/get-role";
import { createSupabaseServerClient } from "@/lib/supabase-server";
import { whCan, WH_PERMISSION } from "@/lib/warehouse/permissions";
import ItemsClient, { type WhItem } from "./ItemsClient";
export const dynamic = "force-dynamic";

export default async function WarehouseItemsPage() {
  const { user, role } = await getUserRole();
  if (!user) redirect("/login");
  if (!whCan(role, WH_PERMISSION.viewInventory)) redirect("/dashboard");

  const supabase = createSupabaseServerClient();
  const { data: items } = await supabase
    .from("wh_items")
    .select("id, code, name, unit, category, min_qty, track_batch, track_serial, status")
    .order("code");

  return (
    <AppShell role={role}>
      <ItemsClient initialItems={(items ?? []) as WhItem[]} canManage={whCan(role, WH_PERMISSION.manageMaster)} />
    </AppShell>
  );
}
