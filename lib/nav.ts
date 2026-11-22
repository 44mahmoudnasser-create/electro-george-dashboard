import {
  LayoutDashboard, Users, Wrench, ClipboardList, FolderOpen, AlertTriangle,
  ShoppingCart, CalendarCheck, BarChart3, Scissors, Paintbrush,
  Hammer, History, Cog, Warehouse, MapPin, Boxes, ArrowDownToLine, ArrowLeftRight, Undo2, ShieldCheck, type LucideIcon,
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
};

export type NavGroupKey = "overview" | "production" | "people" | "inventory" | "warehouse" | "system";

export const NAV_GROUPS: { key: NavGroupKey; label: string }[] = [
  { key: "overview", label: "نظرة عامة" },
  { key: "production", label: "الإنتاج" },
  { key: "people", label: "العمالة" },
  { key: "inventory", label: "المخزن والمستندات" },
  { key: "warehouse", label: "المخزن الداخلي" },
  { key: "system", label: "النظام" },
];

export const NAV_ITEMS: NavItem[] = [
  { href: "/dashboard",     label: "لوحة التحكم",       short: "الرئيسية", icon: LayoutDashboard, group: "overview", secretaryVisible: true },
  { href: "/work-orders",   label: "أوامر الشغل",       short: "أوامر",    icon: ClipboardList,   group: "production" },
  { href: "/monitoring/sheet", label: "متابعة الصاج",   short: "الصاج",    icon: Scissors,        group: "production" },
  { href: "/monitoring/paint", label: "متابعة الدهان",  short: "الدهان",   icon: Paintbrush,      group: "production" },
  { href: "/monitoring/assembly", label: "التجميع الميكانيكي", short: "التجميع", icon: Cog,     group: "production" },
  { href: "/attendance",    label: "الحضور",            short: "الحضور",   icon: CalendarCheck,   group: "people", secretaryVisible: true },
  { href: "/technicians",   label: "الفنيين",           short: "الفنيين",  icon: Users,           group: "people", secretaryVisible: true },
  { href: "/skills",        label: "المهارات",          short: "المهارات", icon: Wrench,          group: "people" },
  { href: "/productivity",  label: "الإنتاجية",         short: "الإنتاجية", icon: BarChart3,      group: "people" },
  { href: "/violations",    label: "المخالفات",         short: "المخالفات", icon: AlertTriangle,  group: "people" },
  { href: "/tools",         label: "الأدوات والعهد",    short: "الأدوات",  icon: Hammer,          group: "inventory" },
  { href: "/purchases",     label: "طلبات الشراء",      short: "مشتريات",  icon: ShoppingCart,    group: "inventory", secretaryVisible: true },
  { href: "/files",         label: "الملفات",           short: "الملفات",  icon: FolderOpen,      group: "inventory" },
  { href: "/activity-log",  label: "سجل النشاط",        short: "السجل",    icon: History,         group: "system" },
  { href: "/warehouse",          label: "لوحة المخزن",   short: "المخزن",   icon: Warehouse, group: "warehouse" },
  { href: "/warehouse/locations", label: "مواقع المخزن",  short: "المواقع",  icon: MapPin,    group: "warehouse" },
  { href: "/warehouse/items",    label: "أصناف المخزن",  short: "الأصناف",  icon: Boxes,     group: "warehouse" },
  { href: "/warehouse/inventory",label: "أرصدة المخزن",  short: "الأرصدة",  icon: Boxes,     group: "warehouse" },
  { href: "/warehouse/receiving", label: "استلام المخزن", short: "الاستلام", icon: ArrowDownToLine, group: "warehouse" },
  { href: "/warehouse/requests",  label: "طلبات الصرف",   short: "الصرف",    icon: ClipboardList,   group: "warehouse", secretaryVisible: true },
  { href: "/warehouse/transfers", label: "التحويلات",     short: "التحويل",  icon: ArrowLeftRight,  group: "warehouse" },
  { href: "/warehouse/returns",   label: "المرتجعات",     short: "المرتجع",  icon: Undo2,           group: "warehouse", secretaryVisible: true },
  { href: "/warehouse/permissions", label: "صلاحيات المخزن", short: "الصلاحيات", icon: ShieldCheck, group: "warehouse" },
];

// قسم الشراء (department = purchase) بيشوف صفحة طلبات الشراء بس، بغض النظر عن الدور
export const PURCHASE_TEAM_DEPTS = ["purchase", "supmanager"];

export function navForRole(role: string | null | undefined, department?: string | null): NavItem[] {
  if (PURCHASE_TEAM_DEPTS.includes((department ?? "").toLowerCase())) return NAV_ITEMS.filter(n => n.href === "/purchases");
  // أمين المخزن يشوف قسم المخزن بس
  if (role === "warehouse") return NAV_ITEMS.filter(n => n.group === "warehouse");
  // السكرتير: طلبات الصرف والمرتجعات لقسمه بس (الأزرار نفسها بتتقفل من الداتابيز)
  if (role === "secretary") return NAV_ITEMS.filter(n => n.secretaryVisible);
  if (role === "secretary") return NAV_ITEMS.filter(n => n.secretaryVisible);
  return NAV_ITEMS;
}

// الروابط مقسمة على مجموعات (المجموعات الفاضية بتتشال)
export function navGroupsForRole(role: string | null | undefined, department?: string | null) {
  const items = navForRole(role, department);
  return NAV_GROUPS
    .map(g => ({ ...g, items: items.filter(i => i.group === g.key) }))
    .filter(g => g.items.length > 0);
}

export const isActivePath = (path: string, href: string) => path === href || path.startsWith(href + "/");
