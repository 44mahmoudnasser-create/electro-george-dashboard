import { redirect } from "next/navigation";
import AppShell from "@/components/layout/AppShell";
import { getUserRole } from "@/lib/get-role";
import { createSupabaseServerClient } from "@/lib/supabase-server";
import { WH_PERMISSION } from "@/lib/warehouse/permissions";
import { loadWhPerms } from "@/lib/warehouse/perms.server";
import { fetchAll } from "@/lib/warehouse/fetch-all";
import ItemsClient, { type WhItem, type WhList } from "./ItemsClient";
export const dynamic = "force-dynamic";

export default async function WarehouseItemsPage() {
  const { user, role } = await getUserRole();
  if (!user) redirect("/login");
  const perms = await loadWhPerms(role);
  if (!perms.has(WH_PERMISSION.viewInventory)) redirect("/dashboard");

  // السعر مش بيتقرا هنا خالص (العمود مقفول)، وبيتطلب بالباسورد من زرار "عرض السعر"
  const supabase = createSupabaseServerClient();
  const [items, { data: categories }, { data: manufacturing }, receipts] = await Promise.all([
    fetchAll<any>((from, to) =>
      supabase.from("wh_items")
        .select("id, code, name, name_en, part_no, unit, min_qty, track_batch, track_serial, status, category_id, manufacturing_id, category:wh_categories(name), manufacturing:wh_manufacturing(name)")
        .order("code")
        .range(from, to)),
    supabase.from("wh_categories").select("id, name").order("name"),
    supabase.from("wh_manufacturing").select("id, name").order("name"),
    fetchAll<{ item_id: number; received_at: string }>((from, to) =>
      supabase.from("wh_item_last_receipt").select("item_id, received_at").order("item_id").range(from, to)),
  ]);

  const norm = (v: any) => (Array.isArray(v) ? v[0] : v) ?? null;
  const lastReceipt = new Map(receipts.map(r => [r.item_id, r.received_at as string]));

  return (
    <AppShell role={role}>
      <ItemsClient
        initialItems={items.map((it: any) => ({
          ...it,
          category: norm(it.category),
          manufacturing: norm(it.manufacturing),
          received_at: lastReceipt.get(it.id) ?? null,
        })) as WhItem[]}
        categories={(categories ?? []) as WhList[]}
        manufacturing={(manufacturing ?? []) as WhList[]}
        canManage={perms.has(WH_PERMISSION.manageMaster)}
        canViewPrices={perms.has(WH_PERMISSION.viewPrices)}
      />
    </AppShell>
  );
}
