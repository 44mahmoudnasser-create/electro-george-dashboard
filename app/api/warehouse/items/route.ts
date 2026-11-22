import { NextResponse } from "next/server";
import { currentUser } from "@/lib/warehouse/api-auth";
import { WH_PERMISSION } from "@/lib/warehouse/permissions";
import { loadWhPerms } from "@/lib/warehouse/perms.server";
import { encryptValue } from "@/lib/warehouse/secure";

// الأعمدة اللي بترجع للواجهة (السعر مش منها أبداً)
const COLS = "id, code, name, name_en, part_no, unit, min_qty, track_batch, track_serial, status, category_id, manufacturing_id";

type Body = {
  id?: number;
  code: string;
  name: string;
  name_en?: string | null;
  part_no?: string | null;
  unit: string;
  min_qty: number;
  track_batch: boolean;
  track_serial: boolean;
  status: "ACTIVE" | "INACTIVE";
  category_id: number | null;
  manufacturing_id: number | null;
  unit_price?: string | null;
};

const UNITS = ["عدد", "كيلو", "متر", "لتر", "علبة", "لفة", "متر مربع"];

function validate(b: Body): string | null {
  const code = (b.code ?? "").trim().toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9._/-]{0,29}$/.test(code)) return "كود البازار لازم يكون حروف إنجليزية وأرقام وشرطات (من 1 لـ 30 حرف)";
  if (!b.name?.trim()) return "الاسم العربي مطلوب";
  if (!UNITS.includes(b.unit)) return "اختار وحدة القياس";
  if (!(Number(b.min_qty) >= 0)) return "الحد الأدنى لازم يكون صفر أو أكبر";
  if (b.unit_price && !(Number(b.unit_price) >= 0)) return "السعر لازم يكون رقم صحيح";
  return null;
}

function fields(b: Body) {
  return {
    code: b.code.trim().toUpperCase(),
    name: b.name.trim(),
    name_en: b.name_en?.trim() || null,
    part_no: b.part_no?.trim() || null,
    unit: b.unit,
    min_qty: Number(b.min_qty) || 0,
    track_batch: !!b.track_batch,
    track_serial: !!b.track_serial,
    status: b.status,
    category_id: b.category_id || null,
    manufacturing_id: b.manufacturing_id || null,
  };
}

async function save(req: Request, isCreate: boolean) {
  const me = await currentUser();
  if (!me) return NextResponse.json({ error: "مش مسجل دخول" }, { status: 401 });
  if (!(await loadWhPerms(me.role)).has(WH_PERMISSION.manageMaster)) return NextResponse.json({ error: "مش مسموحلك" }, { status: 403 });

  const body = (await req.json()) as Body;
  const err = validate(body);
  if (err) return NextResponse.json({ error: err }, { status: 400 });
  if (!isCreate && !body.id) return NextResponse.json({ error: "الصنف مش محدد" }, { status: 400 });

  const row: Record<string, unknown> = fields(body);
  if (body.unit_price !== undefined && body.unit_price !== null && String(body.unit_price).trim() !== "") {
    try {
      row.unit_price_enc = encryptValue(String(Number(body.unit_price)));
    } catch (e) {
      return NextResponse.json({ error: "إعداد التشفير ناقص على السيرفر" }, { status: 500 });
    }
    row.price_updated_at = new Date().toISOString();
  }

  const query = isCreate
    ? me.supabase.from("wh_items").insert(row).select(COLS).single()
    : me.supabase.from("wh_items").update(row).eq("id", body.id!).select(COLS).single();
  const { data, error } = await query;
  if (error) {
    const msg = error.message.includes("duplicate") ? "كود البازار ده مستخدم قبل كده" : error.message;
    return NextResponse.json({ error: msg }, { status: 400 });
  }
  return NextResponse.json({ item: data });
}

export async function POST(req: Request) {
  return save(req, true);
}

export async function PATCH(req: Request) {
  return save(req, false);
}
