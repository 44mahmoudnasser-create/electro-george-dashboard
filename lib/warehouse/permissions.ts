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
  managePermissions: "manage_permissions",
} as const;

// الأدوار اللي ممكن تتعدل صلاحياتها من الشاشة
export const WH_ROLES = ["manager", "warehouse", "admin", "secretary"] as const;

// وصف كل صلاحية بالعربي (للشاشة)
export const WH_PERMISSION_LABELS: Record<string, { label: string; description: string }> = {
  view_inventory: { label: "عرض المخزون", description: "يشوف المواقع والأصناف والأرصدة والحركات" },
  manage_master: { label: "إدارة المواقع والأصناف", description: "يضيف ويعدّل أماكن التخزين والأصناف" },
  receive: { label: "الاستلام", description: "يسجل استلام بضاعة" },
  request_create: { label: "طلب صرف", description: "يعمل طلب صرف لقسمه" },
  request_review: { label: "مراجعة الطلبات", description: "يوافق أو يرفض طلبات الصرف" },
  issue: { label: "الصرف", description: "يصرف المواد على الطلبات المعتمدة" },
  transfer: { label: "التحويل", description: "ينقل أصناف بين الأماكن" },
  return_create: { label: "مرتجع", description: "يسجل مرتجع لقسمه" },
  return_verify: { label: "التحقق من المرتجعات", description: "يتحقق من المرتجعات وينقل المقبول للتخزين" },
  view_prices: { label: "عرض الأسعار", description: "يشوف سعر الوحدة بعد كتابة الباسورد" },
  manage_permissions: { label: "إدارة الصلاحيات", description: "يغيّر صلاحيات المخزن لكل دور" },
};

// لازم تطابق wh_role_permissions في migrations 040 و 041
const MATRIX: Record<string, string[]> = {
  admin: [WH_PERMISSION.viewInventory, WH_PERMISSION.requestCreate, WH_PERMISSION.returnCreate],
  manager: [
    WH_PERMISSION.viewInventory, WH_PERMISSION.manageMaster, WH_PERMISSION.receive,
    WH_PERMISSION.requestCreate, WH_PERMISSION.requestReview, WH_PERMISSION.issue,
    WH_PERMISSION.transfer, WH_PERMISSION.returnCreate, WH_PERMISSION.returnVerify,
    WH_PERMISSION.viewPrices, WH_PERMISSION.managePermissions,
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
