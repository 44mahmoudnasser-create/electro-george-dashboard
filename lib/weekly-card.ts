import ExcelJS from "exceljs";
import { deptLabel } from "@/lib/roles";

// كارت ساعات العمل الأسبوعية: ورقة لكل مجموعة، وكل سطر = يوم + بند
// ساعات البند = (عدد اللي اشتغلوا على البند) × 8 ساعات، مع خصم الإذن
// العمل الإضافي = 3 ساعات × عدد اللي عندهم عمل إضافي على البند

export type CardGroup = { id: number; name: string; department: string; supervisor_id: number | null };
export type CardTech = { id: number; name: string; department: string | null; grade: string };
export type CardAtt = { tech_id: number; date: string; status: string };
export type CardPerm = { tech_id: number; date: string; permission_type: string };
export type CardOt = { tech_id: number; date: string };
export type CardAsg = {
  tech_id: number; date: string;
  item: { item_no: number; work_order: { wo_number: string } | { wo_number: string }[] | null }
    | { item_no: number; work_order: { wo_number: string } | { wo_number: string }[] | null }[] | null;
  work_order_item_id?: number;
};

export type CardInput = {
  from: string; to: string;                 // yyyy-mm-dd
  groups: CardGroup[];
  groupMembers: { group_id: number; tech_id: number }[];
  technicians: CardTech[];
  attendance: CardAtt[];
  permissions: CardPerm[];
  overtime: CardOt[];
  assignments: CardAsg[];
};

const HOURS_PER_DAY = 8;
const OVERTIME_PER_PERSON = 4;
const fmtHours = (n: number) => String(Math.round(n * 100) / 100);

const fmtDM = (iso: string) => {
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
};
const dayLabel = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const wd = dt.toLocaleDateString("ar-EG", { weekday: "long", timeZone: "UTC" });
  return `${wd} ${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}`;
};
const days = (from: string, to: string) => {
  const out: string[] = [];
  const [y1, m1, d1] = from.split("-").map(Number);
  const [y2, m2, d2] = to.split("-").map(Number);
  const cur = new Date(Date.UTC(y1, m1 - 1, d1));
  const end = new Date(Date.UTC(y2, m2 - 1, d2));
  while (cur <= end) {
    out.push(cur.toISOString().slice(0, 10));
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return out;
};
// خصم الإذن من الـ 8 ساعات
const permissionDeduction = (type: string | undefined) => {
  if (!type || type === "—") return 0;
  if (type.includes("نصف يوم")) return 4;
  if (type.includes("ساعتين")) return 2;
  return 0;
};
const labelOf = (a: CardAsg) => {
  const it = Array.isArray(a.item) ? a.item[0] : a.item;
  if (!it) return "بند";
  const wo = Array.isArray(it.work_order) ? it.work_order[0] : it.work_order;
  return `${wo?.wo_number ?? "—"} #${it.item_no}`;
};

// يحسب صفوف الكارت لكل مجموعة
export function computeWeeklyCard(input: CardInput) {
  const techById = new Map(input.technicians.map(t => [t.id, t] as const));
  const attOf = new Map(input.attendance.map(a => [`${a.tech_id}|${a.date}`, a.status] as const));
  const permOf = new Map(input.permissions.map(p => [`${p.tech_id}|${p.date}`, p.permission_type] as const));
  const otSet = new Set(input.overtime.map(o => `${o.tech_id}|${o.date}`));
  const allDays = days(input.from, input.to);

  const membersOf = (g: CardGroup) => {
    const ids = new Set<number>(input.groupMembers.filter(m => m.group_id === g.id).map(m => m.tech_id));
    if (g.supervisor_id) ids.add(g.supervisor_id);
    return Array.from(ids).filter(id => techById.has(id));
  };

  const groups = input.groups
    .map(g => ({ g, members: membersOf(g) }))
    .sort((a, b) => deptLabel(a.g.department).localeCompare(deptLabel(b.g.department), "ar") || a.g.name.localeCompare(b.g.name, "ar"))
    .map(({ g, members }) => {
      const memberSet = new Set(members);
      const rows: { day: string; woNo: string; hours: string; rework: string; overtime: string; notes: string }[] = [];
      const absentIds = new Set<number>();
      let absentDays = 0;

      allDays.forEach(day => {
        // أغياب الأسبوع للمجموعة
        members.forEach(id => {
          if (attOf.get(`${id}|${day}`) === "غياب") { absentIds.add(id); absentDays++; }
        });

        // كل فرد "حاضر" في اليوم ده: ساعاته = 8 - الإذن، وبتتقسم على البنود اللي اتعين عليها
        const dayAssign = input.assignments.filter(a => a.date === day && memberSet.has(a.tech_id));
        const itemsOfPerson = new Map<number, Set<string>>();
        const labelsByPerson = new Map<number, string[]>();
        dayAssign.forEach(a => {
          const lbl = labelOf(a);
          if (!itemsOfPerson.has(a.tech_id)) itemsOfPerson.set(a.tech_id, new Set());
          itemsOfPerson.get(a.tech_id)!.add(lbl);
        });
        itemsOfPerson.forEach((set, id) => labelsByPerson.set(id, Array.from(set).sort((x, y) => x.localeCompare(y, "ar"))));

        // المجاميع لكل بند
        const byItem = new Map<string, { hours: number; ot: number; people: string[]; notes: string[] }>();
        const ensure = (lbl: string) => {
          if (!byItem.has(lbl)) byItem.set(lbl, { hours: 0, ot: 0, people: [], notes: [] });
          return byItem.get(lbl)!;
        };
        labelsByPerson.forEach((labels, id) => {
          const name = techById.get(id)?.name ?? `#${id}`;
          const st = attOf.get(`${id}|${day}`);
          // بنحسب بس الحضور: غياب / أجازة / مأمورية / لم يُسجل مابيتحسبوش
          if (st !== "حاضر") {
            if (st === "غياب") absentIds.add(id);
            labels.forEach(lbl => ensure(lbl).notes.push(`${st === "غياب" ? "غياب" : "لم يُسجل"}: ${name}`));
            return;
          }
          const ded = permissionDeduction(permOf.get(`${id}|${day}`));
          const available = Math.max(0, HOURS_PER_DAY - ded);
          const share = available / labels.length;
          labels.forEach(lbl => {
            const item = ensure(lbl);
            item.hours += share;
            item.people.push(name);
            if (ded) item.notes.push(`إذن ${ded === 4 ? "نصف يوم" : "ساعتين"}: ${name}`);
          });
          // العمل الإضافي بيتحسب مرة واحدة للفرد، على أول بند ليه
          if (otSet.has(`${id}|${day}`)) ensure(labels[0]).ot += 1;
        });

        const items = Array.from(byItem.entries()).sort((a, b) => a[0].localeCompare(b[0], "ar"));
        items.forEach(([lbl, it]) => {
          rows.push({
            day: dayLabel(day),
            woNo: lbl,
            hours: fmtHours(it.hours),
            rework: "",
            overtime: it.ot ? String(it.ot * OVERTIME_PER_PERSON) : "",
            notes: it.notes.join("، "),
          });
        });
      });

      // لو المجموعة مفيهاش أي تعيين في الفترة، الكارت بيوضح ده بدل ما يبان فاضي
      if (rows.length === 0) {
        rows.push({ day: "—", woNo: "لا توجد تعيينات في الفترة", hours: "0", rework: "", overtime: "", notes: "" });
      }
      // الفورم الأصلي فيه 7 صفوف، فبنكمّل الصفوف الفاضية عشان الشكل يفضل زي الفورم
      while (rows.length < 7) {
        rows.push({ day: "", woNo: "", hours: "", rework: "", overtime: "", notes: "" });
      }

      // مجموع ساعات الصفوف (نفس الأرقام اللي في العمود)، ومجموع العمل الإضافي
      const totalHours = rows.reduce((a, r) => a + (parseFloat(r.hours) || 0), 0);
      const totalOvertime = rows.reduce((a, r) => a + (parseFloat(r.overtime) || 0), 0);

      const dept = deptLabel(g.department);
      const absentNames = Array.from(absentIds).map(id => techById.get(id)?.name ?? "").filter(Boolean);
      return {
        group: g.name,
        dept,
        weekFrom: fmtDM(input.from),
        weekTo: fmtDM(input.to),
        members: String(members.length),
        absentPeople: String(absentIds.size),
        absentHours: String(absentDays * HOURS_PER_DAY),
        totalHours: fmtHours(totalHours),
        totalOvertime: fmtHours(totalOvertime),
        notes: absentNames.length ? `الغائبين: ${absentNames.join("، ")}` : "",
        rows,
      };
    });

  return groups;
}

// ملف Excel: شيت لكل قسم، وجوه كل شيت جدول لكل مجموعة
export async function buildWeeklyCard(input: CardInput): Promise<Blob> {
  const groups = computeWeeklyCard(input);
  const wb = new ExcelJS.Workbook();
  wb.creator = "Electro George";

  const thin = { style: "thin" as const, color: { argb: "FF9CA3AF" } };
  const box = { top: thin, left: thin, bottom: thin, right: thin };
  const HEADERS = ["اليوم", "أمر الشغل / البند", "الساعات", "إعادة العمل", "العمل الإضافي", "ملاحظات"];
  const WIDTHS = [18, 22, 11, 12, 14, 48];

  // الأقسام بنفس ترتيب الكارت
  const depts: string[] = [];
  groups.forEach(g => { if (!depts.includes(g.dept)) depts.push(g.dept); });
  if (depts.length === 0) depts.push("بدون مجموعات");

  const usedNames = new Set<string>();
  const sheetName = (name: string) => {
    let base = name.replace(/[\\/?*\[\]:]/g, " ").trim().slice(0, 28) || "قسم";
    let n = base, k = 2;
    while (usedNames.has(n)) n = `${base} ${k++}`;
    usedNames.add(n);
    return n;
  };

  depts.forEach(dept => {
    const ws = wb.addWorksheet(sheetName(dept), {
      views: [{ rightToLeft: true, state: "frozen", ySplit: 2 }],
      pageSetup: { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 },
    });
    ws.columns = WIDTHS.map(width => ({ width }));

    // عنوان الشيت
    ws.mergeCells(1, 1, 1, HEADERS.length);
    const title = ws.getCell(1, 1);
    title.value = `كارت ساعات العمل — ${dept}`;
    title.font = { bold: true, size: 14, color: { argb: "FF1E3A8A" } };
    title.alignment = { horizontal: "center", vertical: "middle" };
    ws.getRow(1).height = 24;
    ws.mergeCells(2, 1, 2, HEADERS.length);
    const sub = ws.getCell(2, 1);
    sub.value = `الفترة من ${fmtDM(input.from)} إلى ${fmtDM(input.to)}`;
    sub.font = { size: 11, color: { argb: "FF4B5563" } };
    sub.alignment = { horizontal: "center" };

    let r = 4;
    const deptGroups = groups.filter(g => g.dept === dept);
    if (deptGroups.length === 0) {
      ws.getCell(r, 1).value = "لا توجد مجموعات في هذا القسم";
      return;
    }

    deptGroups.forEach(g => {
      // رأس المجموعة
      ws.mergeCells(r, 1, r, HEADERS.length);
      const gh = ws.getCell(r, 1);
      gh.value = `المجموعة: ${g.group}   ·   عدد الأفراد: ${g.members}   ·   الغائبين: ${g.absentPeople}   ·   ساعات الغياب: ${g.absentHours}`;
      gh.font = { bold: true, size: 12, color: { argb: "FFFFFFFF" } };
      gh.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF2449B8" } };
      gh.alignment = { horizontal: "right", vertical: "middle", indent: 1 };
      ws.getRow(r).height = 22;
      r++;

      // رأس الجدول
      HEADERS.forEach((h, c) => {
        const cell = ws.getCell(r, c + 1);
        cell.value = h;
        cell.font = { bold: true };
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE5E7EB" } };
        cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
        cell.border = box;
      });
      r++;

      // صفوف البيانات (من غير الصفوف الفاضية بتاعة فورم الـ Word)
      g.rows.filter(row => row.day || row.woNo).forEach(row => {
        const vals: (string | number | null)[] = [
          row.day, row.woNo,
          row.hours === "" ? null : Number(row.hours),
          row.rework || null,
          row.overtime === "" ? null : Number(row.overtime),
          row.notes || null,
        ];
        vals.forEach((v, c) => {
          const cell = ws.getCell(r, c + 1);
          cell.value = v;
          cell.border = box;
          cell.alignment = { horizontal: c === 5 ? "right" : "center", vertical: "middle", wrapText: true };
        });
        r++;
      });

      // الإجمالي
      const totals: (string | number | null)[] = ["الإجمالي", null, Number(g.totalHours), null, Number(g.totalOvertime), null];
      totals.forEach((v, c) => {
        const cell = ws.getCell(r, c + 1);
        cell.value = v;
        cell.font = { bold: true };
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEFF6FF" } };
        cell.border = box;
        cell.alignment = { horizontal: "center", vertical: "middle" };
      });
      r++;

      if (g.notes) {
        ws.mergeCells(r, 1, r, HEADERS.length);
        const n = ws.getCell(r, 1);
        n.value = g.notes;
        n.font = { italic: true, color: { argb: "FFB91C1C" } };
        n.alignment = { horizontal: "right", wrapText: true };
        r++;
      }
      r++;   // سطر فاضي بين المجموعات
    });
  });

  const buf = await wb.xlsx.writeBuffer();
  return new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}
