// صلاحيات المخزن على مستوى الواجهة.
// لازم تطابق جدول wh_role_permissions في supabase/040_warehouse_foundation.sql.
// الداتابيز هي الحماية الفعلية؛ دي عشان الواجهة تخفي اللي مش مسموح.

export const WH_PERMISSION = {
  viewInventory: "view_inventory",
  manageMaster: "manage_master",
  receive: "receive",
  requestCreate: "request_create",
  requestReview: "request_review",
  issue: "issue",
  transfer: "transfer",
  returnCreate: "return_create",
  returnVerify: "return_verify",
  viewPrices: "view_prices",
} as const;

// لازم تطابق wh_role_permissions في migrations 040 و 041
const MATRIX: Record<string, string[]> = {
  admin: [WH_PERMISSION.viewInventory, WH_PERMISSION.requestCreate, WH_PERMISSION.returnCreate],
  manager: [
    WH_PERMISSION.viewInventory, WH_PERMISSION.manageMaster, WH_PERMISSION.receive,
    WH_PERMISSION.requestCreate, WH_PERMISSION.requestReview, WH_PERMISSION.issue,
    WH_PERMISSION.transfer, WH_PERMISSION.returnCreate, WH_PERMISSION.returnVerify,
    WH_PERMISSION.viewPrices,
  ],
  warehouse: [
    WH_PERMISSION.viewInventory, WH_PERMISSION.manageMaster, WH_PERMISSION.receive,
    WH_PERMISSION.requestReview, WH_PERMISSION.issue, WH_PERMISSION.transfer, WH_PERMISSION.returnVerify,
    WH_PERMISSION.viewPrices,
  ],
  secretary: [WH_PERMISSION.requestCreate, WH_PERMISSION.returnCreate],
};

export const whCan = (role: string | null | undefined, permission: string) =>
  (MATRIX[role ?? ""] ?? []).includes(permission);
