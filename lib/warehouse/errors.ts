// ترجمة رسائل الداتابيز للعربي. الكود بيتحط في أول الرسالة من الـ functions.
const MESSAGES: Record<string, string> = {
  NOT_ALLOWED: "لا تملك صلاحية تنفيذ هذه العملية",
  INSUFFICIENT_STOCK: "الرصيد غير كافٍ في هذا الموقع",
  LOCATION_INACTIVE: "هذا الموقع موقوف",
  LOCATION_PARENT: "المستوى الأب غير صحيح",
  ITEM_INACTIVE: "الصنف موقوف",
  BATCH_REQUIRED: "هذا الصنف يُتتبَّع بالدفعات، ويجب إدخال رقم الدفعة",
  SERIAL_REQUIRED: "هذا الصنف يُتتبَّع بالرقم التسلسلي، ويجب إدخال رقم تسلسلي والكمية 1",
  QTY_INVALID: "يجب أن تكون الكمية أكبر من صفر",
  QTY_EXCEEDS_OPEN: "الكمية أكبر من المتبقي في الطلب",
  QTY_EXCEEDS_UNVERIFIED: "الكمية أكبر من المتبقي للتحقق",
  DEPT_MISMATCH: "يمكنك الطلب لقسمك فقط",
  BAD_STATUS: "لا يُسمح بتنفيذ العملية في هذه الحالة",
  NO_LINES: "يجب إضافة بند واحد على الأقل",
  REASON_REQUIRED: "يجب كتابة سبب الرفض",
  LINE_NOT_IN_REQUEST: "البند ليس تابعًا لهذا الطلب",
  LINE_NOT_IN_DOCUMENT: "البند ليس تابعًا لهذا المستند",
  NO_QUARANTINE_LOCATION: "لا يوجد موقع حجر (مرتجعات) مفعّل",
  SAME_LOCATION: "يجب أن يكون الموقعان مختلفين",
  NOT_A_RETURN: "هذا المستند ليس مرتجعًا",
  DEPARTMENT_REQUIRED: "اختر القسم",
  BALANCE_NOT_FOUND: "تعذّر العثور على هذا الرصيد",
  WO_ITEM_NOT_FOUND: "تعذّر العثور على بند أمر العمل",
  HOLD_NOT_FOUND: "تعذّر العثور على هذا الحجز",
  HOLD_NOT_ACTIVE: "هذا الحجز مفكوك بالفعل",
  NOT_FOUND: "تعذّر العثور على هذا السجل",
};

export function whError(message: string): string {
  if (message.includes("wh_items_part_no_key")) return "رقم القطعة هذا موجود لصنف آخر";
  if (message.includes("wh_items_code_key")) return "رمز الصنف هذا موجود لصنف آخر";
  const code = Object.keys(MESSAGES).find(k => message.includes(k));
  if (code) {
    const detail = message.split(code)[1]?.replace(/^[:\s]+/, "").trim();
    return detail ? `${MESSAGES[code]} (${detail})` : MESSAGES[code];
  }
  return message;
}
