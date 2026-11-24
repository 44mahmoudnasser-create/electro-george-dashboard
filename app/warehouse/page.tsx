import { redirect } from "next/navigation";
import AppShell from "@/components/layout/AppShell";
import { getUserRole } from "@/lib/get-role";
import { createSupabaseServerClient } from "@/lib/supabase-server";
import { WH_PERMISSION } from "@/lib/warehouse/permissions";
import { loadWhPerms } from "@/lib/warehouse/perms.server";
import { fetchAll } from "@/lib/warehouse/fetch-all";
import WarehouseDashboardClient, { type WhDashboardData } from "./WarehouseDashboardClient";
export const dynamic = "force-dynamic";

export default async function WarehouseDashboardPage() {
  const { user, role } = await getUserRole();
  if (!user) redirect("/login");
  const perms = await loadWhPerms(role);
  if (!perms.has(WH_PERMISSION.viewInventory)) redirect("/dashboard");

  const supabase = createSupabaseServerClient();
  const [items, { data: locations }, balances, { data: recent }] = await Promise.all([
    fetchAll<any>((from, to) =>
      supabase.from("wh_items").select("id, code, name, name_en, unit, min_qty").eq("status", "ACTIVE").order("code").range(from, to)),
    supabase.from("wh_locations").select("id, code, name, level, status").order("code"),
    fetchAll<any>((from, to) =>
      supabase.from("wh_inventory").select("item_id, location_id, qty_on_hand, qty_reserved, qty_available").order("id").range(from, to)),
    supabase.from("wh_transactions")
      .select("id, txn_type, qty_change, created_at, item:wh_items(code, name, name_en, unit), location:wh_locations(code)")
      .order("created_at", { ascending: false })
      .limit(10),
  ]);

  // إجمالي المتاح لكل صنف + لكل موقع (من الأرصدة)
  const availByItem = new Map<number, number>();
  const availByLocation = new Map<number, number>();
  for (const b of balances ?? []) {
    availByItem.set(b.item_id, (availByItem.get(b.item_id) ?? 0) + Number(b.qty_available));
    availByLocation.set(b.location_id, (availByLocation.get(b.location_id) ?? 0) + Number(b.qty_available));
  }

  const lowStock = (items ?? [])
    .map(it => ({ ...it, available: availByItem.get(it.id) ?? 0 }))
    .filter(it => Number(it.min_qty) > 0 && it.available < Number(it.min_qty))
    .slice(0, 20);

  const data: WhDashboardData = {
    itemsCount: items?.length ?? 0,
    locationsCount: (locations ?? []).filter(l => l.status === "ACTIVE").length,
    lowStock,
    byLocation: (locations ?? [])
      .map(l => ({ id: l.id, code: l.code, name: l.name, available: availByLocation.get(l.id) ?? 0 }))
      .filter(l => l.available > 0),
    recent: (recent ?? []).map((r: any) => ({
      id: r.id,
      txn_type: r.txn_type,
      qty_change: Number(r.qty_change),
      created_at: r.created_at,
      item: Array.isArray(r.item) ? r.item[0] : r.item,
      location: Array.isArray(r.location) ? r.location[0] : r.location,
    })),
  };

  return (
    <AppShell role={role}>
      <WarehouseDashboardClient data={data} />
    </AppShell>
  );
}
