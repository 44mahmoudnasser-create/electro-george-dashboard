import { createSupabaseServerClient } from "@/lib/supabase-server";

// صلاحيات المخزن للدور الحالي من الداتابيز (المصدر الوحيد — الشاشة بتعدلها من صفحة الصلاحيات)
export async function loadWhPerms(role: string | null | undefined): Promise<Set<string>> {
  if (!role) return new Set();
  const supabase = createSupabaseServerClient();
  const { data } = await supabase.from("wh_role_permissions").select("permission").eq("role", role);
  return new Set((data ?? []).map(r => r.permission as string));
}
