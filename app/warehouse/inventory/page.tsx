import { redirect } from "next/navigation";
import AppShell from "@/components/layout/AppShell";
import { getUserRole } from "@/lib/get-role";
import { createSupabaseServerClient } from "@/lib/supabase-server";
import { WH_PERMISSION } from "@/lib/warehouse/permissions";
import { loadWhPerms } from "@/lib/warehouse/perms.server";
import { fetchAll } from "@/lib/warehouse/fetch-all";
import InventoryClient, { type WhBalance } from "./InventoryClient";
export const dynamic = "force-dynamic";

export default async function WarehouseInventoryPage() {
  const { user, role } = await getUserRole();
  if (!user) redirect("/login");
  const perms = await loadWhPerms(role);
  if (!perms.has(WH_PERMISSION.viewInventory)) redirect("/dashboard");

  const supabase = createSupabaseServerClient();
  // PostgREST بيرجّع 1000 صف بس في الطلب، فبنجيب كل الأرصدة على دفعات
  const balances = await fetchAll<any>((from, to) =>
    supabase
      .from("wh_inventory")
      .select("id, batch_no, serial_no, qty_on_hand, qty_reserved, qty_available, item:wh_items(code, name, name_en, unit, min_qty), location:wh_locations(code, name)")
      .order("id", { ascending: true })
      .range(from, to));

  const rows: WhBalance[] = balances.map((b: any) => ({
    id: b.id,
    batch_no: b.batch_no,
    serial_no: b.serial_no,
    qty_on_hand: Number(b.qty_on_hand),
    qty_reserved: Number(b.qty_reserved),
    qty_available: Number(b.qty_available),
    item: Array.isArray(b.item) ? b.item[0] : b.item,
    location: Array.isArray(b.location) ? b.location[0] : b.location,
  }));

  const { data: locations } = await supabase
    .from("wh_locations").select("id, code, name").order("code");

  return (
    <AppShell role={role}>
      <InventoryClient rows={rows} locations={locations ?? []} />
    </AppShell>
  );
}
