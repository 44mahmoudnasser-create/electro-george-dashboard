import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase-server";
import { DEPT_CHOICE_COOKIE, choiceValueFor, sessionIdFromAccessToken } from "@/lib/dept-choice";

// السكرتير بيختار قسمه بعد الدخول: بنغير القسم الحالي (switch_department بتتأكد إنه مسموح)، وبنسجّل إن الاختيار اتعمل لهذا الدخول
export async function POST(request: Request) {
  const supabase = createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "لازم تسجل دخول الأول" }, { status: 401 });

  const { dept } = await request.json().catch(() => ({}));
  if (!dept || typeof dept !== "string") return NextResponse.json({ error: "اختار قسم" }, { status: 400 });

  const { error } = await supabase.rpc("switch_department", { p_dept: dept });
  if (error) return NextResponse.json({ error: error.message }, { status: 403 });

  const { data: { session } } = await supabase.auth.getSession();
  const sessionId = session?.access_token ? sessionIdFromAccessToken(session.access_token) : null;
  if (!sessionId) return NextResponse.json({ error: "تعذّر تسجيل الاختيار، سجل دخول تاني" }, { status: 500 });

  const res = NextResponse.json({ ok: true, dept });
  res.cookies.set(DEPT_CHOICE_COOKIE, await choiceValueFor(sessionId), {
    httpOnly: true, sameSite: "lax", secure: true, path: "/",
  });
  return res;
}
