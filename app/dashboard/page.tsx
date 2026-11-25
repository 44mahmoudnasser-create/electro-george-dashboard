import { createSupabaseServerClient } from "@/lib/supabase-server";
import { getUserRole } from "@/lib/get-role";
import { redirect } from "next/navigation";
import AppShell from "@/components/layout/AppShell";
import DashboardClient from "./DashboardClient";
import { canSeeMaterialPlanning } from "@/lib/nav";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const supabase = createSupabaseServerClient();
  const { user, role, department } = await getUserRole();
  if (!user) redirect("/login");
  // قسم الشراء مالوش داشبورد، بيدخل على طلبات الشراء على طول
  if (role === "purchase" || ["purchase", "supmanager"].includes((department ?? "").toLowerCase())) redirect("/purchases");
  // تخطيط المواد بيدخل على صفحة سلسلة الإمداد
  if (role === "matplanning" && canSeeMaterialPlanning(role, department)) redirect("/material-planning");
  // أدوار المخزن ومركز التوزيع بتدخل على المخزن (الداشبورد الرئيسي للإدارة والمدير والسكرتير بس)
  if (!["admin", "manager", "secretary"].includes(role)) redirect("/warehouse");

  const isManager = role === "manager";
  const today = new Date().toISOString().split("T")[0];
  const thisMonth = today.slice(0, 7);

  // الحضور اليومي — مفلتر بالقسم لو مش manager
  let attendanceQuery = supabase
    .from("attendance")
    .select("id, status, technician:technicians!inner(name, department)")
    .eq("date", today);
  if (!isManager) attendanceQuery = attendanceQuery.eq("technician.department", department);

  // المخالفات — بنحتاج عددها بس للتنبيهات
  let violationsQuery = supabase
    .from("violations")
    .select("id, date, technician:technicians!inner(department)")
    .gte("date", `${thisMonth}-01`)
    .order("date", { ascending: false });
  if (!isManager) violationsQuery = violationsQuery.eq("technician.department", department);

  const [{ data: items }, { data: attendance }, { data: purchaseItems }, { data: violations }, { data: deptRows }] = await Promise.all([
    supabase.from("work_order_items")
      .select("id, wo_id, item_no, description, qty, job_status, priority, expected_delivery, plan_month, work_order:work_orders(wo_number, client_name, project_name)")
      .order("expected_delivery", { ascending: true, nullsFirst: false }),
    attendanceQuery,
    supabase.from("purchase_items")
      .select("id, item_name, status, expected_supply_date, purchase_order:purchase_orders(order_no, work_order:work_orders(wo_number))")
      .neq("status", "ملغي")
      .order("id", { ascending: false })
      .limit(300),
    violationsQuery,
    // حالة كل قسم تصنيع لكل بند (للمراحل)
    supabase.from("wo_department_status").select("item_id, department, status"),
  ]);

  return (
    <AppShell role={role}>
      <DashboardClient
        items={(items ?? []) as any[]}
        attendance={(attendance ?? []) as any[]}
        purchaseItems={(purchaseItems ?? []) as any[]}
        deptRows={(deptRows ?? []) as any[]}
        violationsThisMonth={violations?.length ?? 0}
        today={today}
        thisMonth={thisMonth}
        role={role}
      />
    </AppShell>
  );
}
