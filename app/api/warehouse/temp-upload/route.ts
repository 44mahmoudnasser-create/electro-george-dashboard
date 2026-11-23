import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getUserRole } from "@/lib/get-role";
import { encryptValue } from "@/lib/warehouse/secure";

// صفحة رفع مؤقتة: بتسجّل دفعة من الأصناف (الكود + الرصيد في MAIN + السعر المشفّر) ثم تقفلها INACTIVE
// للمدير بس. تتشال بعد الرفع.

const CODE_RE = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,29}$/;
const MAX_BATCH = 100;

type In = { code: string; part: string; desc: string; supplier: string; unit: string; qty: number; avg: number; recv: number };

// تاريخ Excel (رقم تسلسلي) لـ YYYY-MM-DD
function excelDate(serial: number): string | null {
  if (!serial || serial <= 0) return null;
  return new Date(Date.UTC(1899, 11, 30) + serial * 86400000).toISOString().slice(0, 10);
}

export async function POST(request: Request) {
  const { user, role } = await getUserRole();
  if (!user) return NextResponse.json({ error: "لازم تسجل دخول" }, { status: 401 });
  if (role !== "manager") return NextResponse.json({ error: "المدير بس" }, { status: 403 });

  const body = await request.json().catch(() => null);
  const items: In[] = Array.isArray(body?.items) ? body.items : [];
  if (items.length === 0 || items.length > MAX_BATCH) {
    return NextResponse.json({ error: `ابعت من 1 لـ ${MAX_BATCH} صنف في المرة` }, { status: 400 });
  }

  const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: loc } = await admin.from("wh_locations").select("id").eq("code", "MAIN").maybeSingle();
  if (!loc) return NextResponse.json({ error: "مفيش مخزن بكود MAIN" }, { status: 500 });

  const codes = items.map(i => String(i.code ?? "").trim());
  const { data: existing } = await admin.from("wh_items").select("code").in("code", codes);
  const existingSet = new Set((existing ?? []).map(r => r.code));

  const result = { inserted: [] as string[], skipped: [] as string[], failed: [] as { code: string; error: string }[] };
  const insertedIds: number[] = [];

  for (const it of items) {
    const code = String(it.code ?? "").trim();
    if (!CODE_RE.test(code)) { result.failed.push({ code, error: "كود غلط" }); continue; }
    if (existingSet.has(code)) { result.skipped.push(code); continue; }
    if (!(Number(it.qty) > 0) || !String(it.desc ?? "").trim()) { result.failed.push({ code, error: "كمية أو اسم غلط" }); continue; }

    const { data: row, error } = await admin.from("wh_items").insert({
      code,
      name: String(it.desc).trim(),
      name_en: null,
      part_no: String(it.part ?? "").trim() || null,
      unit: String(it.unit ?? "عدد").trim() || "عدد",
      status: "ACTIVE",
      supplier_brand: String(it.supplier ?? "").trim() || null,
      receiving_date: excelDate(Number(it.recv)),
      unit_price_enc: encryptValue(String(it.avg)),
      price_updated_at: new Date().toISOString(),
    }).select("id").single();
    if (error || !row) { result.failed.push({ code, error: error?.message ?? "فشل الإضافة" }); continue; }

    const { error: mvErr } = await admin.rpc("post_wh_movement", {
      p_txn_type: "RECEIVE",
      p_affects: "ON_HAND",
      p_item_id: row.id,
      p_location_id: loc.id,
      p_batch_no: "",
      p_serial_no: "",
      p_delta: Number(it.qty),
      p_document_id: null,
      p_reason: "رصيد افتتاحي - جرد 21-11-2026",
    });
    if (mvErr) {
      // الصنف اتسجل بس الرصيد ماتسجلش: نقفله عشان ماينفعش يتصرف فيه، ونبلّغ
      await admin.from("wh_items").update({ status: "INACTIVE" }).eq("id", row.id);
      result.failed.push({ code, error: `الرصيد: ${mvErr.message}` });
      continue;
    }
    insertedIds.push(row.id);
    result.inserted.push(code);
  }

  if (insertedIds.length) {
    const { error } = await admin.from("wh_items").update({ status: "INACTIVE" }).in("id", insertedIds);
    if (error) return NextResponse.json({ ...result, warning: `تعذّر قفل بعض الأصناف: ${error.message}` });
  }

  return NextResponse.json(result);
}
