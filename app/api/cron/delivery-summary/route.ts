import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { cairoDate, sendDeliverySummaries } from "@/lib/purchase-delivery-summary";

// ملخص التوريد اليومي: الساعة 12 الضهر بتوقيت القاهرة
// بيتشغل من Vercel Cron (vercel.json) على 10:00 UTC = 12 الضهر في الشتا، وفي الصيف (توقيت صيفي) بيبقى 1 الضهر

export async function GET(request: Request) {
  // Vercel Cron بيبعت Authorization: Bearer <CRON_SECRET>
  const auth = request.headers.get("authorization");
  if (!process.env.CRON_SECRET || auth !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
  const link = new URL("/purchases", request.url).toString();
  try {
    const result = await sendDeliverySummaries(admin, cairoDate(), link);
    return NextResponse.json(result);
  } catch (err) {
    console.error("Daily delivery summary failed:", err);
    return NextResponse.json({ error: err instanceof Error ? err.message : "فشل الإرسال" }, { status: 500 });
  }
}
