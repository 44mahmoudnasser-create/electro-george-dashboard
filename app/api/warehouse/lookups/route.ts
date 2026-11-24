import { NextResponse } from "next/server";
import { currentUser } from "@/lib/warehouse/api-auth";
import { WH_PERMISSION } from "@/lib/warehouse/permissions";
import { loadWhPerms } from "@/lib/warehouse/perms.server";

// إضافة فئة أو جهة تصنيع من الواجهة
export async function POST(req: Request) {
  const me = await currentUser();
  if (!me) return NextResponse.json({ error: "يجب تسجيل الدخول" }, { status: 401 });
  if (!(await loadWhPerms(me.role)).has(WH_PERMISSION.manageMaster)) return NextResponse.json({ error: "لا تملك الصلاحية اللازمة" }, { status: 403 });

  const { kind, name } = (await req.json()) as { kind: "category" | "manufacturing"; name: string };
  const clean = (name ?? "").trim();
  if (!clean) return NextResponse.json({ error: "الاسم مطلوب" }, { status: 400 });
  const table = kind === "manufacturing" ? "wh_manufacturing" : kind === "category" ? "wh_categories" : null;
  if (!table) return NextResponse.json({ error: "نوع القائمة غير صحيح" }, { status: 400 });

  const { data, error } = await me.supabase.from(table).insert({ name: clean }).select("id, name").single();
  if (error) {
    const msg = error.message.includes("duplicate") ? "هذا الاسم موجود مسبقًا" : error.message;
    return NextResponse.json({ error: msg }, { status: 400 });
  }
  return NextResponse.json({ item: data });
}
