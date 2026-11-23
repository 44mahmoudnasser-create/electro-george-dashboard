import { createSupabaseServerClient } from "@/lib/supabase-server";

type Sb = ReturnType<typeof createSupabaseServerClient>;

export type WhItemOpt = {
  id: number; code: string; name: string; name_en: string | null; unit: string; track_batch: boolean; track_serial: boolean;
};
export type WhLocOpt = { id: number; code: string; name: string; level: string };

// أصناف نشطة (للاختيار في النماذج)
export async function loadItemOptions(sb: Sb): Promise<WhItemOpt[]> {
  const { data } = await sb.from("wh_items")
    .select("id, code, name, name_en, unit, track_batch, track_serial")
    .eq("status", "ACTIVE").order("code");
  return (data ?? []) as WhItemOpt[];
}

// مواقع التخزين (من غير الحجر)
export async function loadStorageLocations(sb: Sb): Promise<WhLocOpt[]> {
  const { data } = await sb.from("wh_locations")
    .select("id, code, name, level")
    .eq("status", "ACTIVE").neq("level", "QUARANTINE").order("code");
  return (data ?? []) as WhLocOpt[];
}

// الأرصدة المتاحة (لاختيار مصدر الصرف / التحويل)
export type WhBalanceOpt = {
  id: number; item_id: number; location_id: number; batch_no: string; serial_no: string;
  qty_available: number; location: { code: string } | null;
  item: { code: string; name: string; name_en: string | null; unit: string } | null;
};
export async function loadAvailableBalances(sb: Sb): Promise<WhBalanceOpt[]> {
  const { data } = await sb.from("wh_inventory")
    .select("id, item_id, location_id, batch_no, serial_no, qty_available, location:wh_locations(code), item:wh_items(code, name, name_en, unit)")
    .gt("qty_available", 0)
    .order("id");
  return (data ?? []).map((b: any) => ({
    ...b,
    qty_available: Number(b.qty_available),
    location: Array.isArray(b.location) ? b.location[0] : b.location,
    item: Array.isArray(b.item) ? b.item[0] : b.item,
  })) as WhBalanceOpt[];
}
