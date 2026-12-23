// تسميات الأدوار والأقسام بالعربي للعرض في الـ UI

export const ROLE_LABEL: Record<string, string> = {
  admin: "مدير النظام",
  manager: "مدير المصنع",
  secretary: "سكرتارية",
  warehouse: "أمين المخزن",
  dcmanger: "مدير مركز التوزيع",
  dcspv: "مشرف مركز التوزيع",
  matplanning: "تخطيط المواد",
  matspv: "مشرف المواد",
  purchase: "المشتريات",
  planing: "التخطيط",
  planning: "التخطيط",
  viewer: "عرض فقط",
  transport: "النقل",
};

// أدوار "عرض فقط": بتشوف كل الصفحات والبيانات زي المدير، لكن ما تقدرش تحفظ أو تعدّل أي حاجة.
// المنع الحقيقي في الداتابيز (058_viewer_read_only)، والمتصفح بيوقف طلبات الحفظ برسالة واضحة.
export const VIEWER_ROLES = ["planing", "planning", "viewer"];
export const isViewerRole = (role?: string | null) => !!role && VIEWER_ROLES.includes(role);
// التخطيط: عرض فقط في كل السيستم، ما عدا بيانات أوامر العمل بيعدّلها (065_planning_edit_work_orders)
export const PLANNER_ROLES = ["planing", "planning"];
export const isPlannerRole = (role?: string | null) => !!role && PLANNER_ROLES.includes(role);
// الدور اللي الصفحات بتتعامل بيه في العرض: "عرض فقط" بيشوف زي المدير
export const viewAsRole = (role: string) => (isViewerRole(role) ? "manager" : role);

// قسم النقل: بيشوف صفحة العمل الإضافي والبيات بس (عرض فقط)، وبيوصله إشعار بالاعتماد والإلغاء.
// بيتحدد بالقسم (أو الدور transport)، ولازم يفضل زي is_transport_user() في الداتابيز (070).
export const TRANSPORT_ROLE = "transport";
export const isTransportUser = (role?: string | null, department?: string | null) =>
  role !== "manager" && (role === TRANSPORT_ROLE || (department ?? "").trim().toLowerCase() === "transport");

// أسماء الأقسام الثابتة (اسم واحد لكل قسم في كل الشاشات، من غير كلمة "قسم")
export const DEPT_LABEL: Record<string, string> = {
  SHEET: "الصاج",
  PAINT: "الدهان",
  ELEC_ASSEMBLY: "التجميع الكهربي",
  MECH_ASSEMBLY: "التجميع الميكانيكي",
  // "assembly" في الداتابيز اسم قديم لقسم التجميع الميكانيكي (009_departments_aliases)
  ASSEMBLY: "التجميع الميكانيكي",
  DESIGN: "مكتب التصميم",
  PURCHASE: "المشتريات",
  // سلسلة الإمداد قسم فيه تدرج وظيفي: SUPMANAGER هو مديره
  SUPPLYCHAIN: "سلسلة الإمداد",
  SUPMANAGER: "مدير سلسلة الإمداد",
  TRANSPORT: "النقل",
};

export const roleLabel = (role?: string | null) =>
  (role && ROLE_LABEL[role]) || "مستخدم";

export const deptLabel = (dept?: string | null) =>
  !dept ? "كل الأقسام" : DEPT_LABEL[dept.toUpperCase()] ?? dept;

export const initials = (name?: string | null, email?: string | null) => {
  const src = (name ?? "").trim() || (email ?? "").split("@")[0] || "?";
  const parts = src.split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "?";
};
