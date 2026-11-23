import { redirect } from "next/navigation";
import AppShell from "@/components/layout/AppShell";
import { getUserRole } from "@/lib/get-role";
import { createSupabaseServerClient } from "@/lib/supabase-server";
import { WH_PERMISSION } from "@/lib/warehouse/permissions";
import { loadWhPerms } from "@/lib/warehouse/perms.server";
import { loadAvailableBalances, loadItemOptions } from "@/lib/warehouse/loaders";
import RequestsClient, { type WhRequest } from "./RequestsClient";
export const dynamic = "force-dynamic";

export default async function WarehouseRequestsPage() {
  const { user, role, department } = await getUserRole();
  if (!user) redirect("/login");
  const perms = await loadWhPerms(role);
  if (!perms.has(WH_PERMISSION.viewInventory) && !perms.has(WH_PERMISSION.requestCreate)) redirect("/dashboard");

  const supabase = createSupabaseServerClient();
  const [items, balances, { data: requests }, { data: wos }, { data: deptRows }] = await Promise.all([
    loadItemOptions(supabase),
    perms.has(WH_PERMISSION.issue) ? loadAvailableBalances(supabase) : Promise.resolve([]),
    supabase.from("wh_material_requests")
      .select("id, req_no, department, status, needed_date, notes, reject_reason, created_at, wo:work_orders(wo_number), lines:wh_material_request_lines(id, item_id, qty_requested, qty_issued, item:wh_items(code, name, name_en, unit))")
      .order("created_at", { ascending: false })
      .limit(100),
    supabase.from("work_orders").select("id, wo_number").order("id", { ascending: false }).limit(300),
    role === "manager"
      ? supabase.from("app_users").select("department").not("department", "is", null)
      : Promise.resolve({ data: [] as { department: string }[] }),
  ]);

  const departments = Array.from(new Set((deptRows ?? []).map((d: any) => d.department as string))).sort();

  const list: WhRequest[] = (requests ?? []).map((r: any) => ({
    id: r.id,
    req_no: r.req_no,
    department: r.department,
    status: r.status,
    needed_date: r.needed_date,
    notes: r.notes,
    reject_reason: r.reject_reason,
    created_at: r.created_at,
    wo_number: (Array.isArray(r.wo) ? r.wo[0]?.wo_number : r.wo?.wo_number) ?? null,
    lines: (r.lines ?? []).map((l: any) => ({
      id: l.id,
      item_id: l.item_id,
      qty_requested: Number(l.qty_requested),
      qty_issued: Number(l.qty_issued),
      item: Array.isArray(l.item) ? l.item[0] : l.item,
    })),
  }));

  return (
    <AppShell role={role}>
      <RequestsClient
        requests={list}
        items={items}
        balances={balances}
        workOrders={(wos ?? []) as { id: number; wo_number: string }[]}
        departments={departments}
        myDepartment={department ?? ""}
        isManager={role === "manager"}
        canCreate={perms.has(WH_PERMISSION.requestCreate)}
        canReview={perms.has(WH_PERMISSION.requestReview)}
        canIssue={perms.has(WH_PERMISSION.issue)}
      />
    </AppShell>
  );
}
