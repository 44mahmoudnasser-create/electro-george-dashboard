// صلاحيات المخزن على مستوى الواجهة.
// لازم تطابق جدول wh_role_permissions في supabase/040_warehouse_foundation.sql.
// الداتابيز هي الحماية الفعلية؛ دي عشان الواجهة تخفي اللي مش مسموح.

export const WH_PERMISSION = {
  viewInventory: "view_inventory",
  manageMaster: "manage_master",
} as const;

const MATRIX: Record<string, string[]> = {
  admin: [WH_PERMISSION.viewInventory],
  manager: [WH_PERMISSION.viewInventory, WH_PERMISSION.manageMaster],
  warehouse: [WH_PERMISSION.viewInventory, WH_PERMISSION.manageMaster],
};

export const whCan = (role: string | null | undefined, permission: string) =>
  (MATRIX[role ?? ""] ?? []).includes(permission);
