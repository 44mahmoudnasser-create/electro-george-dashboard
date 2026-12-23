import { createSupabaseServerClient } from "./supabase-server";
import { TRANSPORT_ROLE, isPlannerRole, isTransportUser, isViewerRole, viewAsRole } from "./roles";

export type ShellUserData = {
  id: string;
  name: string | null;
  email: string | null;
  role: string;
  department: string | null;
  whPerms: string[];
  readOnly?: boolean;   // حساب "عرض فقط"
  planner?: boolean;    // التخطيط: عرض فقط + تعديل أوامر العمل
};

// بيانات المستخدم اللي بتظهر في القائمة الجانبية (بتتجاب مرة واحدة في app/layout.tsx).
// لو حصل أي خطأ بنرجّع null والقائمة بتجيب البيانات من المتصفح.
export async function getShellUser(): Promise<ShellUserData | null> {
  try {
    const supabase = createSupabaseServerClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return null;
    const { data } = await supabase
      .from("app_users")
      .select("role, full_name, email, department")
      .eq("id", user.id)
      .maybeSingle();
    const metaRole = user.user_metadata?.role as string | undefined;
    const role = data?.role ?? metaRole ?? "admin";
    const transport = isTransportUser(role, data?.department);
    const { data: perms } = await supabase.from("wh_role_permissions").select("permission").eq("role", role);
    return {
      id: user.id,
      name: data?.full_name ?? (user.user_metadata?.full_name as string | undefined) ?? null,
      email: data?.email ?? user.email ?? null,
      role: transport ? TRANSPORT_ROLE : viewAsRole(role),
      department: data?.department ?? null,
      whPerms: (perms ?? []).map(p => p.permission as string),
      readOnly: transport || isViewerRole(role),
      planner: isPlannerRole(role),
    };
  } catch {
    return null;
  }
}
