import { itemName } from "@/lib/warehouse/labels";
import { redirect } from "next/navigation";
import AppShell from "@/components/layout/AppShell";
import { getUserRole } from "@/lib/get-role";
import { createSupabaseServerClient } from "@/lib/supabase-server";
import { WH_PERMISSION } from "@/lib/warehouse/permissions";
import { loadWhPerms } from "@/lib/warehouse/perms.server";
import { loadAvailableBalances, loadStorageLocations } from "@/lib/warehouse/loaders";
import TransfersClient, { type WhTransfer } from "./TransfersClient";
export const dynamic = "force-dynamic";

export default async function WarehouseTransfersPage() {
  const { user, role } = await getUserRole();
  if (!user) redirect("/login");
  const perms = await loadWhPerms(role);
  if (!perms.has(WH_PERMISSION.viewInventory)) redirect("/dashboard");

  const supabase = createSupabaseServerClient();
  const [balances, locations, { data: docs }] = await Promise.all([
    loadAvailableBalances(supabase),
    loadStorageLocations(supabase),
    supabase.from("wh_documents")
      .select("id, doc_no, created_at, note, from_loc:wh_locations!from_location_id(code), to_loc:wh_locations!to_location_id(code), wh_document_lines(qty, item:wh_items(code, name, name_en, unit))")
      .eq("doc_type", "TRANSFER")
      .order("created_at", { ascending: false })
      .limit(25),
  ]);

  const transfers: WhTransfer[] = (docs ?? []).map((d: any) => {
    const from = Array.isArray(d.from_loc) ? d.from_loc[0] : d.from_loc;
    const to = Array.isArray(d.to_loc) ? d.to_loc[0] : d.to_loc;
    const line = (d.wh_document_lines ?? [])[0];
    const item = line ? (Array.isArray(line.item) ? line.item[0] : line.item) : null;
    return {
      id: d.id, doc_no: d.doc_no, created_at: d.created_at, note: d.note,
      from: from?.code ?? "—", to: to?.code ?? "—",
      item: item ? `${item.code} — ${itemName(item)}` : "—", qty: line ? Number(line.qty) : 0, unit: item?.unit ?? "",
    };
  });

  return (
    <AppShell role={role}>
      <TransfersClient balances={balances} locations={locations} transfers={transfers}
        canTransfer={perms.has(WH_PERMISSION.transfer)} />
    </AppShell>
  );
}
