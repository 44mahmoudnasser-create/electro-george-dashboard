import { redirect } from "next/navigation";
import { createClient } from "@supabase/supabase-js";
import AppShell from "@/components/layout/AppShell";
import { getUserRole } from "@/lib/get-role";
import { fetchAll } from "@/lib/warehouse/fetch-all";
import { canSeeMaterialPlanning } from "@/lib/nav";
import { loadWhPerms } from "@/lib/warehouse/perms.server";
import MaterialPlanningClient from "./MaterialPlanningClient";
export const dynamic = "force-dynamic";

const one = (v: any) => (Array.isArray(v) ? v[0] : v) ?? null;

export default async function MaterialPlanningPage() {
  const { user, role, department } = await getUserRole();
  if (!user) redirect("/login");
  if (!canSeeMaterialPlanning(role, department)) redirect("/dashboard");
  // الحجز بصلاحية hold_stock (من صفحة صلاحيات المخزن)
  const canHold = (await loadWhPerms(role)).has("hold_stock");

  // الصفحة للقراءة بس (الحجز بيتعمل من المتصفح بصلاحية المستخدم نفسه عن طريق wh_hold_stock).
  // بنقرا بمفتاح الخدمة بعد التأكد من الدور، علشان سياسات RLS بتاعة أوامر العمل والمخزن متفرقة على أدوار تانية.
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false },
  });

  // الحجوزات لو جدولها مش موجود (051 ماتشغلش) الصفحة تفضل شغالة وتعرض تنبيه
  let holdsError: string | null = null;
  // اسم مخطط المواد بيتكتب في خانة التوقيع في نموذج طلب الشراء
  const { data: me } = await sb.from("app_users").select("full_name").eq("id", user.id).maybeSingle();
  const plannerName = me?.full_name ?? user.user_metadata?.full_name ?? null;

  const [orders, items, bom, totalBom, whItems, balances, holds] = await Promise.all([
    fetchAll<any>((f, t) => sb.from("work_orders")
      .select("id, wo_number, client_name, project_name, description")
      .order("id", { ascending: false }).range(f, t)),
    fetchAll<any>((f, t) => sb.from("work_order_items")
      .select("id, wo_id, item_no, description, part_no, qty, status, job_status, expected_delivery, plan_month")
      .order("id", { ascending: true }).range(f, t)),
    fetchAll<any>((f, t) => sb.from("wo_bom_items")
      .select("id, work_order_id, work_order_item_id, s_no, qty, unit, description, part_no, remark, department, qty_dispensed")
      .order("id", { ascending: true }).range(f, t)),
    fetchAll<any>((f, t) => sb.from("wo_total_bom")
      .select("id, wo_id, s_no, qty, unit, description, part_no, remark")
      .order("id", { ascending: true }).range(f, t)),
    // من غير السعر (unit_price_enc)
    fetchAll<any>((f, t) => sb.from("wh_items")
      .select("id, code, name, name_en, part_no, unit, min_qty, status, category:wh_categories(name)")
      .order("code", { ascending: true }).range(f, t)),
    fetchAll<any>((f, t) => sb.from("wh_inventory")
      .select("id, item_id, location_id, batch_no, serial_no, qty_on_hand, qty_reserved, qty_available, location:wh_locations(code, name, level)")
      .order("id", { ascending: true }).range(f, t)),
    fetchAll<any>((f, t) => sb.from("wh_stock_holds")
      .select("id, inventory_id, item_id, location_id, batch_no, serial_no, qty, work_order_item_id, note, status, created_at, released_at")
      .order("id", { ascending: false }).range(f, t))
      .catch((e: Error) => { holdsError = e.message; return [] as any[]; }),
  ]);

  return (
    <AppShell role={role}>
      <MaterialPlanningClient
        orders={orders}
        items={items.map(i => ({ ...i, qty: Number(i.qty) }))}
        bom={bom.map(b => ({ ...b, qty: Number(b.qty), qty_dispensed: Number(b.qty_dispensed ?? 0) }))}
        totalBom={totalBom.map(b => ({ ...b, qty: Number(b.qty) }))}
        whItems={whItems.map(w => ({ ...w, min_qty: Number(w.min_qty ?? 0), category: one(w.category)?.name ?? null }))}
        balances={balances.map(b => ({
          ...b,
          qty_on_hand: Number(b.qty_on_hand), qty_reserved: Number(b.qty_reserved), qty_available: Number(b.qty_available),
          location: one(b.location),
        }))}
        holds={holds.map(h => ({ ...h, qty: Number(h.qty) }))}
        holdsError={holdsError}
        canHold={canHold}
        plannerName={plannerName}
      />
    </AppShell>
  );
}
