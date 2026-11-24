import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { currentUser } from "@/lib/warehouse/api-auth";
import { WH_PERMISSION } from "@/lib/warehouse/permissions";
import { loadWhPerms } from "@/lib/warehouse/perms.server";
import { decryptValue } from "@/lib/warehouse/secure";

// عرض سعر الصنف: لازم الباسورد يتكتب تاني، والسعر بيرجع مرة واحدة بس للطلب ده
export async function POST(req: Request, { params }: { params: { id: string } }) {
  const me = await currentUser();
  if (!me) return NextResponse.json({ error: "يجب تسجيل الدخول" }, { status: 401 });
  if (!(await loadWhPerms(me.role)).has(WH_PERMISSION.viewPrices)) return NextResponse.json({ error: "لا تملك صلاحية عرض الأسعار" }, { status: 403 });

  const { password } = (await req.json().catch(() => ({}))) as { password?: string };
  if (!password) return NextResponse.json({ error: "أدخل كلمة المرور" }, { status: 400 });

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY!;

  // تأكيد كلمة المرور في عميل منفصل من غير ما نغيّر جلسة المستخدم
  const check = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error: authErr } = await check.auth.signInWithPassword({ email: me.email, password });
  if (authErr) return NextResponse.json({ error: "كلمة المرور غير صحيحة" }, { status: 403 });

  // قراءة السعر المشفّر بمفتاح الخدمة (العمود مقفول على المستخدمين العاديين)
  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data } = await admin.from("wh_items").select("unit_price_enc").eq("id", Number(params.id)).maybeSingle();
  if (!data?.unit_price_enc) return NextResponse.json({ error: "لا يوجد سعر مسجَّل لهذا الصنف" }, { status: 404 });

  try {
    return NextResponse.json({ price: decryptValue(data.unit_price_enc) });
  } catch {
    return NextResponse.json({ error: "تعذّر فك التشفير" }, { status: 500 });
  }
}
