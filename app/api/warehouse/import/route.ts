import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { currentUser } from "@/lib/warehouse/api-auth";
import { WH_PERMISSION } from "@/lib/warehouse/permissions";
import { loadWhPerms } from "@/lib/warehouse/perms.server";
import { encryptValue } from "@/lib/warehouse/secure";
import { UNITS } from "@/lib/warehouse/units";

// استيراد الأصناف + الرصيد الافتتاحي من ملف الأعمار. بيشتغل مرة واحدة بس على مكان MAIN.
type Row = {
  code: string; part_no: string; name: string; supplier_brand: string;
  unit: string; qty: number; price: number; receiving_date: string;
};

const CODE_RE = /^[A-Z0-9][A-Z0-9._/-]{0,29}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_ROWS = 5000;

function validateRow(r: Row, i: number): string | null {
  const n = i + 1;
  if (!CODE_RE.test(r.code)) return `صف ${n}: كود "${r.code}" مش صالح`;
  if (!r.name?.trim()) return `صف ${n}: الاسم فاضي`;
  if (!UNITS.includes(r.unit)) return `صف ${n}: وحدة "${r.unit}" مش معروفة`;
  if (!(Number(r.qty) > 0)) return `صف ${n}: الكمية لازم تكون أكبر من صفر`;
  if (!(Number(r.price) >= 0)) return `صف ${n}: السعر لازم يكون صفر أو أكبر`;
  if (r.receiving_date && !DATE_RE.test(r.receiving_date)) return `صف ${n}: تاريخ الاستلام لازم يكون YYYY-MM-DD`;
  return null;
}

export async function POST(req: Request) {
  const me = await currentUser();
  if (!me) return NextResponse.json({ error: "مش مسجل دخول" }, { status: 401 });
  const perms = await loadWhPerms(me.role);
  if (!perms.has(WH_PERMISSION.manageMaster) || !perms.has(WH_PERMISSION.receive)) {
    return NextResponse.json({ error: "الاستيراد للمدير وأمين المخزن بس" }, { status: 403 });
  }

  const body = (await req.json().catch(() => null)) as { rows?: Row[] } | null;
  const rows = body?.rows ?? [];
  if (rows.length === 0) return NextResponse.json({ error: "الملف فاضي" }, { status: 400 });
  if (rows.length > MAX_ROWS) return NextResponse.json({ error: `الحد الأقصى ${MAX_ROWS} صف` }, { status: 400 });

  for (let i = 0; i < rows.length; i++) {
    const err = validateRow(rows[i], i);
    if (err) return NextResponse.json({ error: err }, { status: 400 });
  }
  const codes = rows.map(r => r.code);
  if (new Set(codes).size !== codes.length) return NextResponse.json({ error: "فيه أكواد مكررة في الملف" }, { status: 400 });

  // مكان الاستيراد
  const { data: loc } = await me.supabase.from("wh_locations").select("id").eq("code", "MAIN").maybeSingle();
  if (!loc) return NextResponse.json({ error: "مكان MAIN مش موجود" }, { status: 400 });

  // منع تكرار الرصيد: لو فيه أرصدة في المكان ده، الاستيراد اتعمل قبل كده
  const { count: invCount } = await me.supabase.from("wh_inventory").select("id", { count: "exact", head: true }).eq("location_id", loc.id);
  if ((invCount ?? 0) > 0) return NextResponse.json({ error: "فيه أرصدة في المخزن أصلاً، الاستيراد اتعمل قبل كده" }, { status: 409 });

  let encrypted: string[];
  try {
    encrypted = rows.map(r => encryptValue(String(Number(r.price))));
  } catch {
    return NextResponse.json({ error: "إعداد التشفير ناقص على السيرفر" }, { status: 500 });
  }

  // الأصناف بتتكتب بالـ service role عشان السعر (عمود محمي) ومفيش صلاحية للمستخدم عليه
  const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
  const now = new Date().toISOString();
  const payload = rows.map((r, i) => ({
    code: r.code,
    name: r.name.trim(),
    part_no: r.part_no?.trim() || null,
    unit: r.unit,
    supplier_brand: r.supplier_brand?.trim() || null,
    receiving_date: r.receiving_date || null,
    min_qty: 0,
    status: "ACTIVE",
    unit_price_enc: encrypted[i],
    price_updated_at: now,
  }));
  for (let s = 0; s < payload.length; s += 500) {
    const { error } = await admin.from("wh_items").upsert(payload.slice(s, s + 500), { onConflict: "code" });
    if (error) return NextResponse.json({ error: `الأصناف: ${error.message}` }, { status: 400 });
  }

  const { data: items, error: idsErr } = await admin.from("wh_items").select("id, code").in("code", codes);
  if (idsErr || !items) return NextResponse.json({ error: idsErr?.message ?? "تعذّر قراءة الأصناف" }, { status: 400 });
  const idOf = new Map(items.map(it => [it.code, it.id as number]));

  // الرصيد الافتتاحي: بيتسجل من خلال الدالة الرسمية (تسجيل استلام) بالمستخدم نفسه، في معاملة واحدة
  const lines = rows.map(r => ({ item_id: idOf.get(r.code), qty: Number(r.qty) }));
  if (lines.some(l => !l.item_id)) return NextResponse.json({ error: "فيه أصناف متسجلتش" }, { status: 400 });
  const { data: docId, error: recErr } = await me.supabase.rpc("post_receiving", {
    p_location_id: loc.id,
    p_note: "رصيد افتتاحي من ملف الأعمار 21-11-2026",
    p_lines: lines,
  });
  if (recErr) return NextResponse.json({ error: `الرصيد: ${recErr.message}` }, { status: 400 });

  return NextResponse.json({ items: items.length, lines: lines.length, document: docId });
}
