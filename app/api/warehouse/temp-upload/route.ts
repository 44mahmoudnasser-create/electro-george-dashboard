import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getUserRole } from "@/lib/get-role";
import { encryptValue } from "@/lib/warehouse/secure";

// صفحة رفع مؤقتة: بتسجّل دفعة من الأصناف (الكود + الاسمين + الرصيد في MAIN + السعر المشفّر) للمدير بس.
// تتشال بعد الرفع.

const CODE_RE = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,29}$/;
const MAX_BATCH = 100;
const ARABIC = /[؀-ۿ]/;

type In = { code: string; part: string; desc: string; supplier: string; unit: string; qty: number; avg: number; recv: number };

// تاريخ Excel (رقم تسلسلي) لـ YYYY-MM-DD
function excelDate(serial: number): string | null {
  if (!serial || serial <= 0) return null;
  return new Date(Date.UTC(1899, 11, 30) + serial * 86400000).toISOString().slice(0, 10);
}

// الاسم العربي والإنجليزي من خانة الوصف في الجرد.
// الوصف ممكن يكون "عربي & English" أو "English & عربي" أو عربي بس أو English بس.
function splitNames(desc: string): { name: string; name_en: string | null } {
  const s = desc.trim();
  if (!ARABIC.test(s)) return { name: "", name_en: s };          // English بس: الاسم العربي فاضي
  const idx = s.lastIndexOf("&");
  if (idx === -1) return { name: s, name_en: null };             // عربي (ممكن فيه أرقام/أكواد) بس
  const left = s.slice(0, idx).trim();
  const right = s.slice(idx + 1).trim();
  const lAr = ARABIC.test(left), rAr = ARABIC.test(right);
  if (left && right && lAr && !rAr) return { name: left, name_en: right };
  if (left && right && !lAr && rAr) return { name: right, name_en: left };
  return { name: s, name_en: null };                             // الاتنين عربي: نسيبه زي ما هو
}

type UpdIn = { code: string; part: string; ar: string; en: string; unit: string; avg: number; recv: number };

// تحديث الأصناف الموجودة من الملف الجديد: الاسم العربي والإنجليزي والسعر والتاريخ والوحدة ورقم القطعة
// الكميات والحركات بتفضل زي ما هي (الكميات في الملفين متطابقة)
async function updateExisting(admin: SupabaseClient, items: UpdIn[]) {
  const result = { updated: [] as string[], notFound: [] as string[], failed: [] as { code: string; error: string }[] };
  for (const it of items) {
    const code = String(it.code ?? "").trim();
    const avg = Number(it.avg);
    if (!CODE_RE.test(code)) { result.failed.push({ code, error: "كود غلط" }); continue; }
    if (!Number.isFinite(avg) || avg <= 0) { result.failed.push({ code, error: "سعر غلط" }); continue; }

    const { data: row, error: findErr } = await admin.from("wh_items").select("id").eq("code", code).maybeSingle();
    if (findErr) { result.failed.push({ code, error: findErr.message }); continue; }
    if (!row) { result.notFound.push(code); continue; }

    const { error } = await admin.from("wh_items").update({
      name: String(it.ar ?? "").trim(),
      name_en: String(it.en ?? "").trim() || null,
      part_no: String(it.part ?? "").trim() || null,
      unit: String(it.unit ?? "").trim() || "عدد",
      unit_price_enc: encryptValue(String(avg)),
      price_updated_at: new Date().toISOString(),
      receiving_date: excelDate(Number(it.recv)),
    }).eq("id", row.id);
    if (error) { result.failed.push({ code, error: error.message }); continue; }
    result.updated.push(code);
  }
  return NextResponse.json(result);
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

  if (body?.mode === "update") {
    return updateExisting(admin, items as unknown as UpdIn[]);
  }

  const { data: loc } = await admin.from("wh_locations").select("id").eq("code", "MAIN").maybeSingle();
  if (!loc) return NextResponse.json({ error: "مفيش مخزن بكود MAIN" }, { status: 500 });

  const codes = items.map(i => String(i.code ?? "").trim());
  const { data: existing } = await admin.from("wh_items").select("code").in("code", codes);
  const existingSet = new Set((existing ?? []).map(r => r.code));

  const result = { inserted: [] as string[], skipped: [] as string[], failed: [] as { code: string; error: string }[] };

  for (const it of items) {
    const code = String(it.code ?? "").trim();
    const desc = String(it.desc ?? "").trim();
    const qty = Number(it.qty);
    const avg = Number(it.avg);
    if (!CODE_RE.test(code)) { result.failed.push({ code, error: "كود غلط" }); continue; }
    if (existingSet.has(code)) { result.skipped.push(code); continue; }
    if (!desc) { result.failed.push({ code, error: "اسم فاضي" }); continue; }
    if (!(qty > 0)) { result.failed.push({ code, error: "كمية غلط" }); continue; }
    // السعر لازم يكون رقم موجب، ومفيش سعر بيتكتب غلط
    if (!Number.isFinite(avg) || avg < 0) { result.failed.push({ code, error: "سعر غلط" }); continue; }

    const { name, name_en } = splitNames(desc);
    const { data: row, error } = await admin.from("wh_items").insert({
      code,
      name,
      name_en,
      part_no: String(it.part ?? "").trim() || null,
      unit: String(it.unit ?? "").trim() || "عدد",
      status: "ACTIVE",
      supplier_brand: String(it.supplier ?? "").trim() || null,
      receiving_date: excelDate(Number(it.recv)),
      unit_price_enc: encryptValue(String(avg)),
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
      p_delta: qty,
      p_document_id: null,
      p_reason: "رصيد افتتاحي - جرد 21-11-2026",
    });
    if (mvErr) {
      // الرصيد ماتسجلش: نشيل الصنف اللي اتضاف عشان ماينفضلش صنف من غير رصيد، ونبلّغ
      await admin.from("wh_items").delete().eq("id", row.id);
      result.failed.push({ code, error: `الرصيد: ${mvErr.message}` });
      continue;
    }
    result.inserted.push(code);
  }

  return NextResponse.json(result);
}
