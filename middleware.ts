import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { DEPT_CHOICE_COOKIE, choiceValueFor, sessionIdFromAccessToken } from "@/lib/dept-choice";

// السكرتير لازم يختار قسمه بعد كل تسجيل دخول قبل ما يفتح أي صفحة
const OPEN_PATHS = ["/login", "/choose-department", "/api/"];

export async function middleware(req: NextRequest) {
  const res = NextResponse.next({ request: { headers: req.headers } });
  const path = req.nextUrl.pathname;
  if (OPEN_PATHS.some(p => path === p || path.startsWith(p))) return res;

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() { return req.cookies.getAll(); },
        setAll(cs: { name: string; value: string; options?: any }[]) {
          cs.forEach(({ name, value, options }) => res.cookies.set(name, value, options));
        },
      },
    },
  );

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return res;

  const { data: row } = await supabase.from("app_users").select("role").eq("id", user.id).maybeSingle();
  if (row?.role !== "secretary") return res;

  const { data: { session } } = await supabase.auth.getSession();
  const sessionId = session?.access_token ? sessionIdFromAccessToken(session.access_token) : null;
  const expected = sessionId ? await choiceValueFor(sessionId) : null;
  if (expected && req.cookies.get(DEPT_CHOICE_COOKIE)?.value === expected) return res;

  const url = req.nextUrl.clone();
  url.pathname = "/choose-department";
  url.search = "";
  return NextResponse.redirect(url);
}

export const config = {
  // كل الصفحات، ما عدا الملفات الثابتة والـ PWA
  matcher: ["/((?!_next/static|_next/image|favicon.ico|sw.js|workbox-.*\\.js|manifest\\.webmanifest|icons/).*)"],
};
