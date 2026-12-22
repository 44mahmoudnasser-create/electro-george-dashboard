// عنوان الإيميل اللي بنبعت عليه الإشعارات: "بريد الإشعارات" (notify_email) بس.
// إيميل الدخول (xxx@eg.com) عمره ما بيتبعت عليه حاجة، حتى لو بريد الإشعارات فاضي.
export function notifyAddress(u: { notify_email?: string | null } | null | undefined): string | null {
  const e = (u?.notify_email ?? "").trim();
  if (!e || !e.includes("@") || /@eg\.com$/i.test(e)) return null;
  return e;
}
