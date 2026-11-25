import ExcelJS from "exceljs";

// يملأ نموذج FPUR003 "Internal Requisition (for Direct Material)" من نفس الملف الأصلي
// (public/templates/internal-requisition-template.xlsx): اللوجو والخطوط والحدود بتتحفظ من الـ template

export type RequisitionLine = { description: string; partNo: string | null; unit: string | null; qty: number };
export type RequisitionData = {
  serial: string;
  issuanceDate: string;          // yyyy-mm-dd
  deliveryDate: string | null;   // yyyy-mm-dd
  supplier: string | null;
  workOrder: string;
  planner: string | null;
  lines: RequisitionLine[];
};

const FIRST_LINE = 11;   // أول صف بنود
const LAST_LINE = 27;    // آخر صف بنود في النموذج (17 سطر)
// أعمدة البند المدموجة: رقم البند A:B، الوصف C:AA، رقم القطعة AB:AD، الوحدة AE:AG، الكمية AH:AJ
const LINE_MERGES: [number, number][] = [[1, 2], [3, 27], [28, 30], [31, 33], [34, 36]];

// yyyy-mm-dd → dd/mm/yyyy
const fmtDate = (iso: string | null) => {
  if (!iso) return "";
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
};

export async function buildRequisition(data: RequisitionData): Promise<ArrayBuffer> {
  const res = await fetch("/templates/internal-requisition-template.xlsx");
  if (!res.ok) throw new Error("تعذّر العثور على قالب نموذج طلب الشراء");
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await res.arrayBuffer());
  const ws = wb.worksheets[0];

  // لو البنود أكتر من 17 بنزوّد صفوف بنفس شكل آخر صف بنود (مفيش دمج تحت الجدول فمحدش بيتأثر)
  const extra = Math.max(0, data.lines.length - (LAST_LINE - FIRST_LINE + 1));
  if (extra > 0) {
    ws.duplicateRow(LAST_LINE, extra, true);
    for (let r = LAST_LINE + 1; r <= LAST_LINE + extra; r++) {
      LINE_MERGES.forEach(([c1, c2]) => {
        try { ws.mergeCells(r, c1, r, c2); } catch { /* متدمجة بالفعل */ }
      });
    }
  }

  ws.getCell("AE3").value = data.serial;
  ws.getCell("G7").value = fmtDate(data.issuanceDate);
  ws.getCell("AD7").value = fmtDate(data.deliveryDate);
  ws.getCell("E8").value = data.supplier ?? "";
  ws.getCell("AB8").value = data.workOrder;

  data.lines.forEach((l, i) => {
    const r = FIRST_LINE + i;
    ws.getCell(r, 1).value = i + 1;
    ws.getCell(r, 3).value = l.description;
    ws.getCell(r, 28).value = l.partNo ?? "";
    ws.getCell(r, 31).value = l.unit ?? "";
    ws.getCell(r, 34).value = l.qty;
  });

  // اسم مخطط المواد تحت خانة التوقيع بتاعته (صف التوقيعات بيتزحلق لو زودنا بنود)
  if (data.planner) ws.getCell(30 + extra, 1).value = data.planner;

  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}

export async function downloadRequisition(data: RequisitionData) {
  const buf = await buildRequisition(data);
  const blob = new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `Internal_requisition_${data.serial}.xlsx`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
