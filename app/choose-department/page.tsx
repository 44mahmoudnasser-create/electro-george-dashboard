import { redirect } from "next/navigation";
import { getUserRole } from "@/lib/get-role";
import { createSupabaseServerClient } from "@/lib/supabase-server";
import ChooseDeptClient from "./ChooseDeptClient";
export const dynamic = "force-dynamic";

// صفحة اختيار القسم للسكرتير بعد الدخول: مفيهاش حاجة غير الاختيار
export default async function ChooseDepartmentPage() {
  const { user, role } = await getUserRole();
  if (!user) redirect("/login");
  if (role !== "secretary") redirect("/dashboard");

  const supabase = createSupabaseServerClient();
  const { data } = await supabase.rpc("my_allowed_departments");
  const allowed = ((data as string[] | null) ?? []).filter(Boolean);

  return <ChooseDeptClient allowed={allowed} />;
}
