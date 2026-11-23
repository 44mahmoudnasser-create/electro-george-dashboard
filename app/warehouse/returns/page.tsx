import { redirect } from "next/navigation";
import AppShell from "@/components/layout/AppShell";
import { getUserRole } from "@/lib/get-role";
import { createSupabaseServerClient } from "@/lib/supabase-server";
import { WH_PERMISSION } from "@/lib/warehouse/permissions";
import { loadWhPerms } from "@/lib/warehouse/perms.server";
import { loadItemOptions, loadStorageLocations } from "@/lib/warehouse/loaders";
import ReturnsClient, { type WhReturn } from "./ReturnsClient";
export const dynamic = "force-dynamic";

export default async function WarehouseReturnsPage() {
  const { user, role, department } = await getUserRole();
  if (!user) redirect("/login");
  const perms = await loadWhPerms(role);
  if (!perms.has(WH_PERMISSION.viewInventory) && !perms.has(WH_PERMISSION.returnCreate)) redirect("/dashboard");

  const supabase = createSupabaseServerClient();
  const [items, locations, { data: docs }, { data: deptRows }] = await Promise.all([
    loadItemOptions(supabase),
    loadStorageLocations(supabase),
    supabase.from("wh_documents")
      .select("id, doc_no, department, created_at, note, wh_document_lines(id, qty, qty_verified, batch_no, serial_no, item:wh_items(code, name, name_en, unit))")
      .eq("doc_type", "RETURN")
      .order("created_at", { ascending: false })
      .limit(50),
    role === "manager"
      ? supabase.from("app_users").select("department").not("department", "is", null)
      : Promise.resolve({ data: [] as { department: string }[] }),
  ]);

  const returns: WhReturn[] = (docs ?? []).map((d: any) => ({
    id: d.id,
    doc_no: d.doc_no,
    department: d.department ?? "—",
    created_at: d.created_at,
    note: d.note,
    lines: (d.wh_document_lines ?? []).map((l: any) => ({
      id: l.id,
      qty: Number(l.qty),
      qty_verified: Number(l.qty_verified),
      batch_no: l.batch_no,
      serial_no: l.serial_no,
      item: Array.isArray(l.item) ? l.item[0] : l.item,
    })),
  }));

  const departments = Array.from(new Set((deptRows ?? []).map((d: any) => d.department as string))).sort();

  return (
    <AppShell role={role}>
      <ReturnsClient
        items={items}
        locations={locations}
        returns={returns}
        departments={departments}
        myDepartment={department ?? ""}
        isManager={role === "manager"}
        canCreate={perms.has(WH_PERMISSION.returnCreate)}
        canVerify={perms.has(WH_PERMISSION.returnVerify)}
      />
    </AppShell>
  );
}
