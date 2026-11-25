// أسماء صلاحيات المخزن ووصفها (للكود والشاشة).
// الصلاحيات نفسها بتتخزن وبتتعدل في جدول wh_role_permissions من صفحة الصلاحيات،
// والكود بيقراها من الداتابيز (lib/warehouse/perms.server.ts). مفيش قايمة ثابتة هنا.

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
  holdStock: "hold_stock",
} as const;

// الأدوار اللي ممكن تتعدل صلاحياتها من الشاشة (الأدوار اللي المستخدمين بيتسجلوا بيها)
export const WH_ROLES = ["manager", "dcmanger", "dcspv", "warehouse", "matplanning", "matspv", "purchase", "admin", "secretary"] as const;

// وصف كل صلاحية بالعربي (للشاشة)
export const WH_PERMISSION_LABELS: Record<string, { label: string; description: string }> = {
  view_inventory: { label: "عرض المخزون", description: "يطّلع على المواقع والأصناف والأرصدة والحركات" },
  manage_master: { label: "إدارة المواقع والأصناف", description: "يضيف ويعدّل أماكن التخزين والأصناف" },
  receive: { label: "الاستلام", description: "يسجّل استلام البضاعة" },
  request_create: { label: "طلب صرف", description: "يُنشئ طلب صرف لقسمه" },
  request_review: { label: "مراجعة الطلبات", description: "يوافق على طلبات الصرف أو يرفضها" },
  issue: { label: "الصرف", description: "يصرف المواد على الطلبات المعتمدة" },
  transfer: { label: "التحويل", description: "ينقل الأصناف بين الأماكن" },
  return_create: { label: "مرتجع", description: "يسجّل مرتجعًا لقسمه" },
  return_verify: { label: "التحقق من المرتجعات", description: "يتحقق من المرتجعات وينقل المقبول إلى التخزين" },
  view_prices: { label: "عرض الأسعار", description: "يطّلع على سعر الوحدة بعد إدخال كلمة المرور" },
  hold_stock: { label: "حجز الرصيد", description: "يحجز كمية من رصيد المخزن لصنف أو لبند أمر عمل، ويفك الحجز" },
  manage_permissions: { label: "إدارة الصلاحيات", description: "يغيّر صلاحيات المخزن لكل دور" },
};
