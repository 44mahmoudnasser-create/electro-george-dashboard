import { createSupabaseServerClient } from "./supabase-server";
import { redirect } from "next/navigation";
import { TRANSPORT_ROLE, isTransportUser, isViewerRole, viewAsRole } from "./roles";

// role هنا هو دور العرض: حساب "عرض فقط" بيرجع "manager" علشان يشوف كل حاجة (readOnly = true)
// قسم النقل (070) بيتحوّل لصفحة الإضافي والبيات من أي صفحة تانية؛ الصفحة نفسها بتبعت allowTransport
export async function getUserRole({ allowTransport = false } = {}): Promise<{ user: any; role: string; department: string | null; readOnly: boolean }> {
  const supabase = createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { user: null, role: "secretary", department: null, readOnly: false };

  const { data } = await supabase
    .from("app_users")
    .select("role, department")
    .eq("id", user.id)
    .maybeSingle();

  const realRole = data?.role ?? "admin";
  if (isTransportUser(realRole, data?.department)) {
    if (!allowTransport) redirect("/overtime");
    return { user, role: TRANSPORT_ROLE, department: data?.department ?? null, readOnly: true };
  }
  return { user, role: viewAsRole(realRole), department: data?.department ?? null, readOnly: isViewerRole(realRole) };
}
