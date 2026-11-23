// ترجمة رسائل الداتابيز للعربي. الكود بيتحط في أول الرسالة من الـ functions.
const MESSAGES: Record<string, string> = {
  NOT_ALLOWED: "مش مسموحلك تعمل العملية دي",
  INSUFFICIENT_STOCK: "الرصيد مش كفاية في الموقع ده",
  LOCATION_INACTIVE: "الموقع ده موقوف",
  LOCATION_PARENT: "المستوى الأب غلط",
  ITEM_INACTIVE: "الصنف موقوف",
  BATCH_REQUIRED: "الصنف ده بيتتبع بالباتش، لازم تكتب رقم الباتش",
  SERIAL_REQUIRED: "الصنف ده بيتتبع بالسيريال، لازم سيريال والكمية 1",
  QTY_INVALID: "الكمية لازم تكون أكبر من صفر",
  QTY_EXCEEDS_OPEN: "الكمية أكبر من المتبقي في الطلب",
  QTY_EXCEEDS_UNVERIFIED: "الكمية أكبر من المتبقي للتحقق",
  DEPT_MISMATCH: "ممكن تطلب لقسمك بس",
  BAD_STATUS: "الحالة دي مش مسموح فيها العملية",
  NO_LINES: "لازم بند واحد على الأقل",
  REASON_REQUIRED: "لازم تكتب سبب الرفض",
  LINE_NOT_IN_REQUEST: "البند مش تبع الطلب ده",
  LINE_NOT_IN_DOCUMENT: "البند مش تبع المستند ده",
  NO_QUARANTINE_LOCATION: "مفيش موقع حجر (مرتجعات) مفعّل",
  SAME_LOCATION: "الموقعين لازم يكونوا مختلفين",
  NOT_A_RETURN: "المستند ده مش مرتجع",
  DEPARTMENT_REQUIRED: "اختار القسم",
  NOT_FOUND: "مش لاقي السجل ده",
};

export function whError(message: string): string {
  if (message.includes("wh_items_part_no_key")) return "رقم القطعة ده موجود لصنف تاني";
  if (message.includes("wh_items_code_key")) return "كود البازار ده موجود لصنف تاني";
  const code = Object.keys(MESSAGES).find(k => message.includes(k));
  if (code) {
    const detail = message.split(code)[1]?.replace(/^[:\s]+/, "").trim();
    return detail ? `${MESSAGES[code]} (${detail})` : MESSAGES[code];
  }
  return message;
}
