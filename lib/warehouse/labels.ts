// اسم الصنف للعرض: الاسمين (عربي وإنجليزي) لو الاتنين موجودين، ولو واحد بس بنعرضه لوحده.
// بعض الأصناف الجرد مالهاش اسم عربي (الاسم العربي فاضي) فمينفعش نعتمد على الاسم العربي لوحده.
export type ItemNames = { name?: string | null; name_en?: string | null };

export function itemName(item?: ItemNames | null): string {
  if (!item) return "—";
  const ar = (item.name ?? "").trim();
  const en = (item.name_en ?? "").trim();
  if (ar && en && ar !== en) return `${ar} — ${en}`;
  return ar || en || "—";
}

// للبحث: يشمل الاسمين
export function itemSearchText(item?: ItemNames | null): string {
  return `${item?.name ?? ""} ${item?.name_en ?? ""}`.toLowerCase();
}
