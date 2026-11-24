import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { createSupabaseServerClient } from "@/lib/supabase-server";
import { cairoDate, sendDeliverySummaries } from "@/lib/purchase-delivery-summary";
import { PURCHASE_TEAM_DEPTS } from "@/lib/nav";

// زرار "إرسال ملخص": بيبعت ملخص توريد اليوم لمدير كل قسم فيه توريد
// بيتعمل بصلاحيات المستخدم (لازم يكون مدير أو فريق الشراء)
export async function POST(request: Request) {
  const supabase = createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const { data: me } = await supabase.from("app_users").select("role, department").eq("id", user.id).maybeSingle();
  const dept = (me?.department ?? "").toLowerCase();
  const allowed = me?.role === "manager" || me?.role === "purchase" || PURCHASE_TEAM_DEPTS.includes(dept);
  if (!allowed) return NextResponse.json({ error: "غير مسموح لك بإرسال ملخص التوريد" }, { status: 403 });

  const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
  const link = new URL("/purchases", request.url).toString();
  try {
    const result = await sendDeliverySummaries(admin, cairoDate(), link);
    return NextResponse.json(result);
  } catch (err) {
    console.error("Delivery summary failed:", err);
    return NextResponse.json({ error: err instanceof Error ? err.message : "فشل الإرسال" }, { status: 500 });
  }
}
