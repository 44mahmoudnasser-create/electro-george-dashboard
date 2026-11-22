import { redirect } from "next/navigation";
import AppShell from "@/components/layout/AppShell";
import { getUserRole } from "@/lib/get-role";
import { createSupabaseServerClient } from "@/lib/supabase-server";
import { WH_PERMISSION } from "@/lib/warehouse/permissions";
import { loadWhPerms } from "@/lib/warehouse/perms.server";
import { loadItemOptions, loadStorageLocations } from "@/lib/warehouse/loaders";
import ReceivingClient from "./ReceivingClient";
export const dynamic = "force-dynamic";

export default async function WarehouseReceivingPage() {
  const { user, role } = await getUserRole();
  if (!user) redirect("/login");
  const perms = await loadWhPerms(role);
  if (!perms.has(WH_PERMISSION.viewInventory)) redirect("/dashboard");

  const supabase = createSupabaseServerClient();
  const [items, locations, { data: docs }] = await Promise.all([
    loadItemOptions(supabase),
    loadStorageLocations(supabase),
    supabase.from("wh_documents")
      .select("id, doc_no, created_at, note, to_location:wh_locations!to_location_id(code), wh_document_lines(qty)")
      .eq("doc_type", "RECEIVING")
      .order("created_at", { ascending: false })
      .limit(25),
  ]);

  const receipts = (docs ?? []).map((d: any) => ({
    id: d.id,
    doc_no: d.doc_no,
    created_at: d.created_at,
    note: d.note,
    location: Array.isArray(d.to_location) ? d.to_location[0]?.code : d.to_location?.code,
    lines: (d.wh_document_lines ?? []).length,
    total_qty: (d.wh_document_lines ?? []).reduce((a: number, l: any) => a + Number(l.qty), 0),
  }));

  return (
    <AppShell role={role}>
      <ReceivingClient items={items} locations={locations} receipts={receipts}
        canReceive={perms.has(WH_PERMISSION.receive)} />
    </AppShell>
  );
}
