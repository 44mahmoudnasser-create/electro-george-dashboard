import { createSupabaseServerClient } from "@/lib/supabase-server";

// المستخدم الحالي ودوره (لو مسجل دخول)، وعميل مربوط بجلسته عشان الـ RLS يشتغل
export async function currentUser() {
  const supabase = createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const { data } = await supabase.from("app_users").select("role").eq("id", user.id).maybeSingle();
  return { id: user.id, email: user.email ?? "", role: (data?.role as string) ?? "admin", supabase };
}
