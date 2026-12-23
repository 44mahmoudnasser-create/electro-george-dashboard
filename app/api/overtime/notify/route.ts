import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import webpush from "web-push";
import { createSupabaseServerClient } from "@/lib/supabase-server";
import { isTransportUser } from "@/lib/roles";
export const dynamic = "force-dynamic";

// إشعار قسم النقل باعتماد الإضافي/البيات أو إلغائه بعد الاعتماد.
// المحتوى كله من overtime_events (بيكتبها trigger في الداتابيز — 070)، مش من المتصفح،
// فالنداء ده مجرد "ابعت اللي لسه ماتبعتش".

type Event = {
  id: number; kind: "overtime" | "bayat"; action: "approved" | "removed";
  date: string; tech_id: number; tech_name: string; route: string | null; created_at: string;
};
const KIND_LABEL = { overtime: "العمل الإضافي", bayat: "البيات" } as const;
const MAX_NAMES = 10;
const MAX_AGE_MS = 24 * 60 * 60 * 1000;   // لو اتأخر أكتر من يوم مايبقاش له لازمة

const names = (list: Event[]) => {
  const shown = list.slice(0, MAX_NAMES).map(e => (e.route ? `${e.tech_name} (${e.route})` : e.tech_name));
  return shown.join("، ") + (list.length > MAX_NAMES ? ` و${list.length - MAX_NAMES} غيرهم` : "");
};

export async function POST() {
  const { data: { user } } = await createSupabaseServerClient().auth.getUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  // قبل ما نعلّم الأحداث إنها اتبعتت، علشان لو الإعداد ناقص ماتضيعش
  webpush.setVapidDetails(
    process.env.VAPID_SUBJECT!, process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY!, process.env.VAPID_PRIVATE_KEY!);
  const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);

  const { data: users, error: usersErr } = await admin.from("app_users").select("id, role, department");
  if (usersErr) return NextResponse.json({ error: usersErr.message }, { status: 500 });
  const ids = (users ?? []).filter(u => isTransportUser(u.role, u.department)).map(u => u.id);
  const { data: subs, error: subsErr } = await admin.from("push_subscriptions")
    .select("id, endpoint, p256dh, auth").in("user_id", ids);
  if (subsErr) return NextResponse.json({ error: subsErr.message }, { status: 500 });

  // التعليم والقراءة في خطوة واحدة: نداءين في نفس اللحظة مايبعتوش نفس الحدث
  const { data: claimed, error } = await admin.from("overtime_events")
    .update({ sent_at: new Date().toISOString() }).is("sent_at", null)
    .select("id, kind, action, date, tech_id, tech_name, route, created_at");
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  // آخر قرار لكل فني في اليوم، ورسالة واحدة لكل (نوع + يوم)
  const last = new Map<string, Event>();
  ((claimed ?? []) as Event[])
    .filter(e => Date.now() - new Date(e.created_at).getTime() < MAX_AGE_MS)
    .sort((a, b) => a.id - b.id)
    .forEach(e => last.set(`${e.kind}|${e.date}|${e.tech_id}`, e));
  const groups = new Map<string, Event[]>();
  last.forEach(e => {
    const k = `${e.kind}|${e.date}`;
    groups.set(k, [...(groups.get(k) ?? []), e]);
  });

  let sent = 0;
  const dead = new Set<number>();
  for (const list of Array.from(groups.values())) {
    const { kind, date } = list[0];
    const approved = list.filter(e => e.action === "approved"), removed = list.filter(e => e.action === "removed");
    const day = new Date(`${date}T00:00:00Z`)
      .toLocaleDateString("ar-EG", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
    const payload = JSON.stringify({
      title: `${approved.length ? "اعتماد" : "إلغاء"} ${KIND_LABEL[kind]} — ${day}`,
      body: [
        approved.length ? `اعتماد ${approved.length}: ${names(approved)}` : "",
        removed.length ? `إلغاء بعد الاعتماد ${removed.length}: ${names(removed)}` : "",
      ].filter(Boolean).join("\n"),
      url: `/overtime?${kind === "bayat" ? "kind=bayat&" : ""}date=${date}`,
    });
    const results = await Promise.allSettled((subs ?? []).map(s =>
      webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload)));
    results.forEach((r, i) => {
      if (r.status === "fulfilled") { sent++; return; }
      const code = (r.reason as any)?.statusCode;
      if ([404, 410].includes(code)) dead.add(subs![i].id);
      else console.error("Overtime push failed:", code ?? r.reason);
    });
  }
  if (dead.size) await admin.from("push_subscriptions").delete().in("id", Array.from(dead));   // اشتراكات انتهت

  return NextResponse.json({ events: last.size, push: sent });
}
