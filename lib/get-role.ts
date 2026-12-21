import { createSupabaseServerClient } from "./supabase-server";
import { isViewerRole, viewAsRole } from "./roles";

// role هنا هو دور العرض: حساب "عرض فقط" بيرجع "manager" علشان يشوف كل حاجة (readOnly = true)
export async function getUserRole(): Promise<{ user: any; role: string; department: string | null; readOnly: boolean }> {
  const supabase = createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { user: null, role: "secretary", department: null, readOnly: false };

  const { data } = await supabase
    .from("app_users")
    .select("role, department")
    .eq("id", user.id)
    .maybeSingle();

  const realRole = data?.role ?? "admin";
  return { user, role: viewAsRole(realRole), department: data?.department ?? null, readOnly: isViewerRole(realRole) };
}
