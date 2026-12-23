import {
  LayoutDashboard, Users, Wrench, ClipboardList, FolderOpen, AlertTriangle,
  ShoppingCart, CalendarCheck, BarChart3, Scissors, Paintbrush,
  Hammer, History, Cog, Warehouse, MapPin, Boxes, ArrowDownToLine, ArrowLeftRight, Undo2, ShieldCheck, Building2, Truck, Clock, type LucideIcon,
} from "lucide-react";

export type NavItem = {
  href: string;
  label: string;     // الاسم الكامل (الـ sidebar)
  short: string;     // الاسم المختصر
  icon: LucideIcon;
  group: NavGroupKey;
  // السكرتير يشوف الداشبورد والحضور بس. أي دور تاني (admin / manager / غير معروف) يشوف كل حاجة
  // الصفحات نفسها بتتحمي بالصلاحيات، والـ nav بس بيخفي الروابط.
  secretaryVisible?: boolean;
  // لو موجودة: الرابط بيظهر بس لما ترجع true (وبيتشال من باقي القواعد)
  only?: (role?: string | null, department?: string | null) => boolean;
};

export type NavGroupKey = "overview" | "production" | "people" | "inventory" | "warehouse" | "supply" | "system";

// تخطيط المواد: أي مدير (من أي قسم)، وتخطيط المواد جوه قسم سلسلة الإمداد
export const canSeeMaterialPlanning = (role?: string | null, department?: string | null) =>
  role === "manager" || (role === "matplanning" && (department ?? "").toUpperCase() === "SUPPLYCHAIN");

export const NAV_GROUPS: { key: NavGroupKey; label: string }[] = [
  { key: "overview", label: "نظرة عامة" },
  { key: "production", label: "الإنتاج" },
  { key: "people", label: "العمالة" },
  { key: "inventory", label: "المخزن والمستندات" },
  { key: "warehouse", label: "المخزن الداخلي" },
  { key: "supply", label: "سلسلة الإمداد" },
  { key: "system", label: "النظام" },
];

export const NAV_ITEMS: NavItem[] = [
  { href: "/dashboard",     label: "لوحة التحكم",       short: "الرئيسية", icon: LayoutDashboard, group: "overview", secretaryVisible: true },
  { href: "/work-orders",   label: "أوامر العمل",       short: "أوامر",    icon: ClipboardList,   group: "production" },
  { href: "/monitoring/sheet", label: "متابعة الصاج",   short: "الصاج",    icon: Scissors,        group: "production" },
  { href: "/monitoring/paint", label: "متابعة الدهان",  short: "الدهان",   icon: Paintbrush,      group: "production" },
  { href: "/monitoring/assembly", label: "التجميع الميكانيكي", short: "التجميع الميكانيكي", icon: Cog,     group: "production" },
  { href: "/attendance",    label: "الحضور",            short: "الحضور",   icon: CalendarCheck,   group: "people", secretaryVisible: true },
  { href: "/technicians",   label: "الفنيين",           short: "الفنيين",  icon: Users,           group: "people", secretaryVisible: true },
  { href: "/overtime",      label: "اعتماد الإضافي والبيات", short: "الإضافي", icon: Clock,         group: "people", only: (role) => role === "manager" || role === "transport" },
  { href: "/skills",        label: "المهارات",          short: "المهارات", icon: Wrench,          group: "people" },
  { href: "/productivity",  label: "الإنتاجية",         short: "الإنتاجية", icon: BarChart3,      group: "people" },
  { href: "/violations",    label: "المخالفات",         short: "المخالفات", icon: AlertTriangle,  group: "people" },
  { href: "/tools",         label: "الأدوات والعهد",    short: "الأدوات",  icon: Hammer,          group: "inventory" },
  { href: "/purchases",     label: "طلبات الشراء",      short: "مشتريات",  icon: ShoppingCart,    group: "inventory", secretaryVisible: true },
  { href: "/files",         label: "الملفات",           short: "الملفات",  icon: FolderOpen,      group: "inventory" },
  { href: "/activity-log",  label: "سجل النشاط",        short: "السجل",    icon: History,         group: "system" },
  { href: "/users-access",  label: "أقسام السكرتارية",  short: "الأقسام",  icon: Building2,       group: "system" },
  { href: "/warehouse",          label: "لوحة المخزن",   short: "المخزن",   icon: Warehouse, group: "warehouse" },
  { href: "/warehouse/locations", label: "مواقع المخزن",  short: "المواقع",  icon: MapPin,    group: "warehouse" },
  { href: "/warehouse/items",    label: "أصناف المخزن",  short: "الأصناف",  icon: Boxes,     group: "warehouse" },
  { href: "/warehouse/inventory",label: "أرصدة المخزن",  short: "الأرصدة",  icon: Boxes,     group: "warehouse" },
  { href: "/warehouse/receiving", label: "استلام المخزن", short: "الاستلام", icon: ArrowDownToLine, group: "warehouse" },
  { href: "/warehouse/requests",  label: "طلبات الصرف",   short: "الصرف",    icon: ClipboardList,   group: "warehouse", secretaryVisible: true },
  { href: "/warehouse/transfers", label: "التحويلات",     short: "التحويل",  icon: ArrowLeftRight,  group: "warehouse" },
  { href: "/warehouse/returns",   label: "المرتجعات",     short: "المرتجع",  icon: Undo2,           group: "warehouse", secretaryVisible: true },
  { href: "/warehouse/permissions", label: "صلاحيات المخزن", short: "الصلاحيات", icon: ShieldCheck, group: "warehouse" },
  { href: "/material-planning", label: "تخطيط المواد", short: "التخطيط", icon: Truck, group: "supply", only: canSeeMaterialPlanning },
];

// قسم الشراء (department = purchase) بيشوف صفحة طلبات الشراء بس، بغض النظر عن الدور
export const PURCHASE_TEAM_DEPTS = ["purchase", "supmanager"];

// قسم سلسلة الإمداد بيشوف روابط المخزن الداخلي (DC) وطلبات الشراء بس، بغض النظر عن الدور
export const SUPPLY_CHAIN_DEPTS = ["SUPPLYCHAIN"];

// الصلاحية اللي بتفتح كل رابط في قسم المخزن (أي واحدة منهم تكفي)
export const WH_NAV_PERMS: Record<string, string[]> = {
  "/warehouse": ["view_inventory"],
  "/warehouse/locations": ["view_inventory"],
  "/warehouse/items": ["view_inventory"],
  "/warehouse/inventory": ["view_inventory"],
  "/warehouse/receiving": ["view_inventory"],
  "/warehouse/requests": ["view_inventory", "request_create"],
  "/warehouse/transfers": ["view_inventory"],
  "/warehouse/returns": ["view_inventory", "return_create"],
  "/warehouse/permissions": ["manage_permissions"],
};

export function navForRole(
  role: string | null | undefined,
  department?: string | null,
  whPerms: string[] = [],
): NavItem[] {
  // الروابط المقصورة (only) بتظهر لأصحابها بس
  const own = NAV_ITEMS.filter(n => n.only?.(role, department));
  return [...baseNavForRole(role, department, whPerms).filter(n => !n.only), ...own];
}

function baseNavForRole(
  role: string | null | undefined,
  department?: string | null,
  whPerms: string[] = [],
): NavItem[] {
  if (role === "transport") return [];   // النقل: صفحة الإضافي والبيات بس (من only)
  // سلسلة الإمداد: المخزن الداخلي (المدير والأدمن كل الروابط، غيرهم حسب الصلاحية) + طلبات الشراء
  if (SUPPLY_CHAIN_DEPTS.includes((department ?? "").toUpperCase())) {
    const allWh = role === "admin" || role === "manager";
    return NAV_ITEMS.filter(n => n.href === "/purchases" || (n.group === "warehouse"
      && (allWh || (WH_NAV_PERMS[n.href] ?? []).some(p => whPerms.includes(p)))));
  }
  // فريق الشراء (بالقسم أو بالدور) بيشوف صفحة طلبات الشراء بس
  if (PURCHASE_TEAM_DEPTS.includes((department ?? "").toLowerCase()) || role === "purchase") {
    return NAV_ITEMS.filter(n => n.href === "/purchases");
  }
  if (role === "admin" || role === "manager") return NAV_ITEMS;
  if (role === "secretary") return NAV_ITEMS.filter(n => n.secretaryVisible);
  // باقي الأدوار (أمين المخزن، DC، Material): قسم المخزن بس، كل رابط حسب صلاحيته
  return NAV_ITEMS.filter(n => {
    if (n.group !== "warehouse") return false;
    const need = WH_NAV_PERMS[n.href] ?? [];
    return need.some(p => whPerms.includes(p));
  });
}

// الروابط مقسمة على مجموعات (المجموعات الفاضية بتتشال)
export function navGroupsForRole(role: string | null | undefined, department?: string | null, whPerms: string[] = []) {
  const items = navForRole(role, department, whPerms);
  return NAV_GROUPS
    .map(g => ({ ...g, items: items.filter(i => i.group === g.key) }))
    .filter(g => g.items.length > 0);
}

export const isActivePath = (path: string, href: string) => path === href || path.startsWith(href + "/");
