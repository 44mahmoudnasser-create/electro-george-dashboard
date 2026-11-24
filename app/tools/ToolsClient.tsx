"use client";
import { useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import Badge from "@/components/ui/Badge";
import Modal from "@/components/ui/Modal";
import EmptyState from "@/components/ui/EmptyState";
import Field, { FormError } from "@/components/ui/Field";
import Spinner from "@/components/ui/Spinner";
import { Page, PageHeader, PageBody, SectionHeader } from "@/components/ui/Page";
import { StatCard } from "@/components/ui/StatCard";
import { SearchInput } from "@/components/ui/Filters";
import { useToast } from "@/components/ui/Toast";
import { Plus, Save, Hammer, Power, PowerOff, ListPlus, Boxes, MousePointerClick, PackageOpen } from "lucide-react";
import { HOLDERS_SELECT, flattenHolders, type Holder } from "@/lib/custody-holders";
import { cn } from "@/lib/utils";

type Tool = {
  id: number; name: string; category: string | null; category_id: number | null; is_consumable: boolean; unit: string;
  department: string | null; active: boolean; stock_qty: number;
};
type Category = { id: number; name: string };
type Item = { id: number; tool_id: number; serial_no: string; status: string; notes: string | null };

const EMPTY_FORM = { name: "", category_id: "", is_consumable: false, unit: "عدد", department: "" };

const TYPE_OPTIONS = [
  { v: false, label: "قابلة لإعادة الاستخدام", hint: "برقم تسلسلي لكل قطعة" },
  { v: true, label: "مستهلكة", hint: "بالكمية، من غير رقم" },
];

// رقم في كل سطر، أو مفصولين بفاصلة / Tab (لصق من إكسل)

// شارة نوع الأداة
function TypeBadge({ consumable, className }: { consumable: boolean; className?: string }) {
  return (
    <Badge
      label={consumable ? "مستهلكة" : "إعادة استخدام"}
      tone={consumable ? "neutral" : "accent"}
      dot={false}
      className={className}
    />
  );
}

type TechLite = { id: number; name: string; department: string | null };

export default function ToolsClient({
  initialTools, initialItems, initialHolders, initialCategories, technicians, departments,
}: {
  initialTools: Tool[]; initialItems: Item[]; initialHolders: Holder[]; initialCategories: Category[];
  technicians: TechLite[]; departments: string[];
}) {
  const toast = useToast();
  const [tools, setTools] = useState<Tool[]>(initialTools);
  const [items, setItems] = useState<Item[]>(initialItems);
  const [selectedId, setSelectedId] = useState<number | null>(initialTools[0]?.id ?? null);
  const [search, setSearch] = useState("");
  // التصنيفات (قابلة للإدارة) + فلاتر القايمة
  const [categories, setCategories] = useState<Category[]>(initialCategories);
  const [catFilter, setCatFilter] = useState<string>("الكل");   // "الكل" | "none" | id
  const [typeFilter, setTypeFilter] = useState<string>("الكل"); // "الكل" | "consumable" | "reusable"
  const catName = (id: number | null | undefined) => categories.find(c => c.id === id)?.name ?? null;
  // العهد المفتوحة (مع الفنيين) — بتتحدث بعد أي صرف
  const [holders, setHolders] = useState<Holder[]>(initialHolders);
  const holdersOf = (toolId: number) => holders.filter(h => h.tool_id === toolId);

  // ─── تسجيل صرف الأداة لفني ───
  const [issueOpen, setIssueOpen] = useState(false);
  const [issueTechId, setIssueTechId] = useState("");
  const [issueQty, setIssueQty] = useState("1");
  const [issueSerials, setIssueSerials] = useState<number[]>([]);
  const [issueNote, setIssueNote] = useState("");
  const [issueBusy, setIssueBusy] = useState(false);
  const [issueError, setIssueError] = useState("");

  const flash = (ok: boolean, text: string) => toast.show(ok, text);

  const selected = tools.find(t => t.id === selectedId) ?? null;
  const filtered = useMemo(
    () => tools.filter(t =>
      (!search || t.name.includes(search)) &&
      (catFilter === "الكل" || (catFilter === "none" ? !t.category_id : String(t.category_id) === catFilter)) &&
      (typeFilter === "الكل" || (typeFilter === "consumable" ? t.is_consumable : !t.is_consumable))
    ),
    [tools, search, catFilter, typeFilter]
  );

  const itemsOf = (toolId: number) => items.filter(i => i.tool_id === toolId);

  const fetchHolders = async () => {
    const { data } = await supabase.from("custody").select(HOLDERS_SELECT)
      .eq("status", "مستلمة").gt("open_qty", 0).order("issued_at");
    if (data) setHolders(flattenHolders(data));
  };

  const openIssue = () => {
    setIssueTechId(""); setIssueQty("1"); setIssueSerials([]); setIssueNote(""); setIssueError("");
    setIssueOpen(true);
  };

  const toggleIssueSerial = (id: number) =>
    setIssueSerials(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);

  const submitIssue = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!selected || issueBusy) return;
    if (!issueTechId) { setIssueError("اختر الفني"); return; }
    const consumable = selected.is_consumable;
    if (consumable && !(parseFloat(issueQty) > 0)) { setIssueError("أدخل كمية صحيحة"); return; }
    if (consumable && parseFloat(issueQty) > selected.stock_qty) {
      setIssueError(`المتاح في المخزن ${selected.stock_qty} ${selected.unit} فقط`); return;
    }
    if (!consumable && issueSerials.length === 0) { setIssueError("اختر قطعة واحدة على الأقل"); return; }
    setIssueBusy(true); setIssueError("");
    const { data, error: e2 } = await supabase.rpc("issue_custody", {
      p_tech_id: Number(issueTechId),
      p_tool_id: selected.id,
      p_qty: consumable ? parseFloat(issueQty) : 1,
      p_serial_ids: consumable ? null : issueSerials,
      p_note: issueNote.trim() || null,
    });
    setIssueBusy(false);
    if (e2) { setIssueError(e2.message); return; }
    if (!consumable) {
      setItems(prev => prev.map(i => issueSerials.includes(i.id) ? { ...i, status: "مع فني" } : i));
    } else {
      const left = selected.stock_qty - parseFloat(issueQty);
      setTools(prev => prev.map(t => t.id === selected.id ? { ...t, stock_qty: left } : t));
    }
    await fetchHolders();
    const techName = technicians.find(t => String(t.id) === issueTechId)?.name ?? "";
    setIssueOpen(false);
    flash(true, `تم صرف ${data}${consumable ? "" : " قطعة"} لـ ${techName}`);
  };
  const countBy = (toolId: number) => {
    const list = itemsOf(toolId);
    const c: Record<string, number> = {};
    list.forEach(i => { c[i.status] = (c[i.status] ?? 0) + 1; });
    return c;
  };

  /* ─────────── إضافة أداة ─────────── */
  const [addOpen, setAddOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const closeAdd = () => { setAddOpen(false); setError(""); };

  const addTool = async (ev?: React.FormEvent) => {
    ev?.preventDefault();
    if (!form.name.trim() || saving) return;
    setSaving(true); setError("");
    const { data, error: e } = await supabase.from("tools").insert({
      name: form.name.trim(),
      category_id: form.category_id ? Number(form.category_id) : null,
      is_consumable: form.is_consumable,
      unit: form.unit.trim() || "عدد",
      department: form.department || null,
    }).select("*").single();
    setSaving(false);
    if (e) { setError(e.message.includes("unique") ? "هذه الأداة موجودة مسبقاً لنفس القسم" : e.message); return; }
    setTools(prev => [...prev, data as Tool].sort((a, b) => a.name.localeCompare(b.name)));
    setSelectedId(data.id);
    setAddOpen(false); setForm(EMPTY_FORM);
    flash(true, `تمت إضافة ${data.name}`);
  };

  /* ─────────── مخزون الكمية (المستهلكة) ─────────── */
  const [stockAdd, setStockAdd] = useState("");
  const [stockBusy, setStockBusy] = useState(false);

  const addStock = async () => {
    if (!selected || stockBusy) return;
    const qty = parseFloat(stockAdd);
    if (!(qty > 0)) { flash(false, "أدخل كمية صحيحة"); return; }
    setStockBusy(true);
    const { data, error: e } = await supabase.rpc("add_tool_stock", { p_tool_id: selected.id, p_qty: qty });
    setStockBusy(false);
    if (e) { flash(false, e.message); return; }
    setTools(prev => prev.map(t => t.id === selected.id ? { ...t, stock_qty: Number(data) } : t));
    setStockAdd("");
    flash(true, `أُضيفت ${qty} ${selected.unit} إلى المخزن`);
  };

  /* ─────────── إدارة التصنيفات ─────────── */
  const [catOpen, setCatOpen] = useState(false);
  const [newCat, setNewCat] = useState("");
  const [catBusy, setCatBusy] = useState(false);
  const [editCat, setEditCat] = useState<{ id: number; name: string } | null>(null);

  const createCategory = async (name: string): Promise<Category | null> => {
    const clean = name.trim();
    if (!clean) return null;
    const { data, error: e } = await supabase.from("tool_categories").insert({ name: clean }).select("id, name").single();
    if (e) { flash(false, e.message.includes("unique") ? "هذا التصنيف موجود مسبقاً" : e.message); return null; }
    const cat = data as Category;
    setCategories(prev => [...prev, cat].sort((a, b) => a.name.localeCompare(b.name, "ar")));
    return cat;
  };

  const addCategoryFromManager = async () => {
    if (catBusy) return;
    setCatBusy(true);
    const cat = await createCategory(newCat);
    setCatBusy(false);
    if (cat) { setNewCat(""); flash(true, `أُضيف تصنيف ${cat.name}`); }
  };

  const saveCategoryName = async () => {
    if (!editCat || catBusy) return;
    const clean = editCat.name.trim();
    if (!clean) return;
    setCatBusy(true);
    const { error: e } = await supabase.from("tool_categories").update({ name: clean }).eq("id", editCat.id);
    setCatBusy(false);
    if (e) { flash(false, e.message.includes("unique") ? "هذا الاسم مستخدم مسبقاً" : e.message); return; }
    setCategories(prev => prev.map(c => c.id === editCat.id ? { ...c, name: clean } : c)
      .sort((a, b) => a.name.localeCompare(b.name, "ar")));
    setEditCat(null);
    flash(true, "عُدِّل اسم التصنيف");
  };

  const deleteCategory = async (c: Category) => {
    if (catBusy) return;
    setCatBusy(true);
    const { error: e } = await supabase.from("tool_categories").delete().eq("id", c.id);
    setCatBusy(false);
    if (e) { flash(false, e.message); return; }
    setCategories(prev => prev.filter(x => x.id !== c.id));
    setTools(prev => prev.map(t => t.category_id === c.id ? { ...t, category_id: null } : t));
    if (catFilter === String(c.id)) setCatFilter("الكل");
    flash(true, `حُذف تصنيف ${c.name}`);
  };

  /* ─────────── تفعيل / تعطيل ─────────── */
  const [toggling, setToggling] = useState(false);

  const toggleActive = async (t: Tool) => {
    if (toggling) return;
    setToggling(true);
    const { error: e } = await supabase.from("tools").update({ active: !t.active }).eq("id", t.id);
    setToggling(false);
    if (e) { flash(false, e.message); return; }
    setTools(prev => prev.map(x => x.id === t.id ? { ...x, active: !t.active } : x));
    flash(true, t.active ? `تم تعطيل ${t.name}` : `تم تفعيل ${t.name}`);
  };

  const sel = selected ? countBy(selected.id) : {};
  const selItems = selected ? itemsOf(selected.id) : [];

  const newToolButton = (
    <div className="flex items-center gap-2">
      <button onClick={() => setCatOpen(true)} className="eg-btn-ghost eg-btn-sm">
        <ListPlus className="size-3.5" />التصنيفات
      </button>
      <button onClick={() => setAddOpen(true)} className="eg-btn-primary eg-btn-sm">
        <Plus className="size-3.5" />أداة جديدة
      </button>
    </div>
  );

  return (
    <Page width="6xl">
      <PageHeader
        title="الأدوات والعهد"
        icon={Hammer}
        subtitle={<span className="tabular-nums">{tools.length} أداة</span>}
        actions={newToolButton}
      />

      <PageBody>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* ═══ الكتالوج ═══ */}
          <div className="lg:sticky lg:top-24 lg:col-span-5 lg:self-start">
            <div className="eg-card overflow-hidden !p-0">
              <div className="border-b border-border/60 p-3">
                <SearchInput value={search} onChange={setSearch} placeholder="بحث باسم الأداة" className="w-full" />
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <select value={catFilter} onChange={e => setCatFilter(e.target.value)} aria-label="فلتر التصنيف"
                    className="eg-select eg-input-sm">
                    <option value="الكل">كل التصنيفات</option>
                    <option value="none">بدون تصنيف</option>
                    {categories.map(c => <option key={c.id} value={String(c.id)}>{c.name}</option>)}
                  </select>
                  <select value={typeFilter} onChange={e => setTypeFilter(e.target.value)} aria-label="فلتر النوع"
                    className="eg-select eg-input-sm">
                    <option value="الكل">كل الأنواع</option>
                    <option value="consumable">مستهلكة</option>
                    <option value="reusable">قابلة لإعادة الاستخدام</option>
                  </select>
                </div>
              </div>
              {filtered.length > 0 ? (
                <ul className="divide-y divide-border/50 lg:max-h-[calc(100dvh-12rem)] lg:overflow-y-auto">
                  {filtered.map(t => {
                    const c = countBy(t.id);
                    const isSelected = t.id === selectedId;
                    return (
                      <li key={t.id}>
                        <button type="button" onClick={() => setSelectedId(t.id)} aria-current={isSelected ? "true" : undefined}
                          className={cn(
                            "relative block w-full px-4 py-2.5 text-start outline-none transition-colors focus-visible:bg-card2/70",
                            isSelected ? "bg-accent/[0.06]" : "hover:bg-card2/50",
                          )}>
                          {isSelected && <span aria-hidden className="absolute inset-y-1.5 start-0 w-[3px] rounded-e-full bg-accent" />}
                          <div className="flex items-center justify-between gap-2">
                            <span className={cn("truncate text-sm font-medium text-text", !t.active && "opacity-50")}>{t.name}</span>
                            <span className="flex shrink-0 items-center gap-1.5">
                              {!t.active && <Badge label="معطَّلة" tone="danger" dot={false} />}
                              <TypeBadge consumable={t.is_consumable} className={cn(!t.active && "opacity-50")} />
                            </span>
                          </div>
                          <div className={cn("mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[11px] leading-5 text-subtext", !t.active && "opacity-50")}>
                            <span>{t.department ?? "كل الأقسام"}</span>
                            {catName(t.category_id) && <span>· {catName(t.category_id)}</span>}
                            {!t.is_consumable && (
                              <span className="tabular-nums">· متاح {c["متاح"] ?? 0} / إجمالي {itemsOf(t.id).length}</span>
                            )}
                            {t.is_consumable && (
                              <span className="tabular-nums">· متاح {t.stock_qty} {t.unit}</span>
                            )}
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <EmptyState
                  compact
                  icon={Hammer}
                  message={tools.length ? "لا توجد أدوات مطابقة للبحث" : "لا توجد أدوات"}
                  action={search
                    ? <button onClick={() => setSearch("")} className="eg-btn-ghost eg-btn-sm">مسح البحث</button>
                    : newToolButton}
                />
              )}
            </div>
          </div>

          {/* ═══ تفاصيل الأداة ═══ */}
          <div className="lg:col-span-7">
            {selected ? (
              <div key={selected.id} className="animate-fade-in space-y-4">
                <div className="eg-card !p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-base font-bold leading-7 text-text">{selected.name}</h2>
                        <TypeBadge consumable={selected.is_consumable} />
                        {!selected.active && <Badge label="معطَّلة" tone="danger" dot={false} />}
                      </div>
                      <p className="mt-0.5 text-xs leading-5 text-subtext">
                        {selected.is_consumable ? "أداة مستهلكة — تُصرف بالكمية" : "أداة قابلة لإعادة الاستخدام — كل قطعة برقم تسلسلي"}
                        {" · "}{selected.department ? `قسم ${selected.department}` : "كل الأقسام"}
                        {catName(selected.category_id) ? ` · ${catName(selected.category_id)}` : ""}
                      </p>
                    </div>
                    <button type="button" onClick={() => toggleActive(selected)} disabled={toggling}
                      className={selected.active ? "eg-btn-danger-soft eg-btn-xs" : "eg-btn-ghost eg-btn-xs"}>
                      {toggling
                        ? <Spinner className="size-3" />
                        : selected.active ? <PowerOff className="size-3" /> : <Power className="size-3" />}
                      {selected.active ? "تعطيل" : "تفعيل"}
                    </button>
                  </div>
                </div>

                {!selected.is_consumable && (
                  <div className="eg-stagger grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <StatCard label="متاح" value={sel["متاح"] ?? 0} tone="success" />
                    <StatCard label="مع فني" value={sel["مع فني"] ?? 0} tone="accent" />
                    <StatCard label="تالف" value={sel["تالف"] ?? 0} tone="warning" />
                    <StatCard label="مفقود" value={sel["مفقود"] ?? 0} tone="danger" />
                  </div>
                )}

                {selected.is_consumable && (
                  <div className="eg-card space-y-3 !p-4">
                    <div className="flex flex-wrap items-end justify-between gap-3">
                      <div>
                        <div className="text-[11px] text-subtext">المتاح للصرف في المخزن</div>
                        <div className="text-2xl font-bold tabular-nums text-text">
                          {selected.stock_qty} <span className="text-sm font-medium text-subtext">{selected.unit}</span>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <input type="number" min="0" step="any" value={stockAdd} onChange={e => setStockAdd(e.target.value)}
                          aria-label="الكمية التي ستُضاف إلى المخزن" placeholder="الكمية" className="eg-input eg-input-sm w-28" />
                        <button type="button" onClick={addStock} disabled={stockBusy || !(parseFloat(stockAdd) > 0)}
                          className="eg-btn-primary eg-btn-sm">
                          {stockBusy ? <Spinner className="size-3.5" /> : <Plus className="size-3.5" />}إضافة للمخزن
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                <div className="eg-card overflow-hidden !p-0">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 px-4 py-3">
                    <div>
                      <div className="text-sm font-bold text-text">مع الفنيين</div>
                      <div className="text-[11px] text-subtext">
                        {selected.is_consumable
                          ? `ما زال مصروفاً مع الفنيين: ${holdersOf(selected.id).reduce((a, h) => a + h.open_qty, 0)} ${selected.unit}`
                          : `${holdersOf(selected.id).length} قطعة مع الفنيين · متاح ${sel["متاح"] ?? 0}`}
                      </div>
                    </div>
                    <button type="button" onClick={openIssue} className="eg-btn-primary eg-btn-sm">
                      <PackageOpen className="size-3.5" />تسجيل صرف
                    </button>
                  </div>
                  {holdersOf(selected.id).length ? (
                    <div className="overflow-x-auto">
                      <table className="eg-table eg-table-compact">
                        <thead>
                          <tr>
                            <th>الفني</th>
                            <th>القسم</th>
                            <th>{selected.is_consumable ? "الكمية" : "الرقم التسلسلي"}</th>
                            <th className="w-32">تاريخ الصرف</th>
                          </tr>
                        </thead>
                        <tbody>
                          {holdersOf(selected.id).map(h => (
                            <tr key={h.id}>
                              <td className="font-medium text-text">{h.tech_name}</td>
                              <td className="text-subtext">{h.tech_dept ?? "—"}</td>
                              <td className={selected.is_consumable ? "tabular-nums" : "font-mono text-text"}>
                                {selected.is_consumable ? `${h.open_qty} ${selected.unit}` : h.serial_no}
                              </td>
                              <td className="tabular-nums text-subtext">{h.issued_at}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <EmptyState compact icon={PackageOpen} message="لا يوجد فني معه هذه الأداة حالياً" />
                  )}
                </div>

                {!selected.is_consumable && (
                  <div className="eg-card overflow-hidden !p-0">
                    {selItems.length ? (
                      <div className="overflow-x-auto">
                        <table className="eg-table eg-table-compact">
                          <thead>
                            <tr>
                              <th>الرقم التسلسلي</th>
                              <th className="w-32">الحالة</th>
                            </tr>
                          </thead>
                          <tbody>
                            {selItems.map(i => (
                              <tr key={i.id}>
                                <td className="font-mono text-text">{i.serial_no}</td>
                                <td><Badge label={i.status} /></td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <EmptyState compact icon={Boxes} message="لا توجد قطع مسجلة لهذه الأداة بعد" />
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="eg-card">
                <EmptyState icon={MousePointerClick} message="اختر أداة من القائمة"
                  description="ستظهر هنا بيانات الأداة وحالة قطعها." />
              </div>
            )}
          </div>
        </div>
      </PageBody>

      {/* ═══ مودال إدارة التصنيفات ═══ */}
      <Modal open={catOpen} onClose={() => { setCatOpen(false); setEditCat(null); }} title="التصنيفات" size="sm">
        <div className="space-y-4">
          <div className="flex gap-2">
            <input value={newCat} onChange={e => setNewCat(e.target.value)} className="eg-input"
              placeholder="اسم التصنيف الجديد" aria-label="اسم التصنيف الجديد" />
            <button type="button" onClick={addCategoryFromManager} disabled={catBusy || !newCat.trim()}
              className="eg-btn-primary eg-btn-sm shrink-0">
              <Plus className="size-3.5" />إضافة
            </button>
          </div>
          {categories.length === 0 ? (
            <EmptyState compact icon={Boxes} message="لا توجد تصنيفات بعد" />
          ) : (
            <ul className="divide-y divide-border/50 rounded-lg border border-border/60">
              {categories.map(c => (
                <li key={c.id} className="flex items-center gap-2 px-3 py-2">
                  {editCat?.id === c.id ? (
                    <>
                      <input value={editCat.name} onChange={e => setEditCat({ id: c.id, name: e.target.value })}
                        className="eg-input eg-input-sm flex-1" aria-label="اسم التصنيف" />
                      <button type="button" onClick={saveCategoryName} disabled={catBusy} className="eg-btn-primary eg-btn-xs">حفظ</button>
                      <button type="button" onClick={() => setEditCat(null)} className="eg-btn-ghost eg-btn-xs">إلغاء</button>
                    </>
                  ) : (
                    <>
                      <span className="flex-1 truncate text-sm text-text">{c.name}</span>
                      <span className="text-[11px] tabular-nums text-subtext">
                        {tools.filter(t => t.category_id === c.id).length} أداة
                      </span>
                      <button type="button" onClick={() => setEditCat({ id: c.id, name: c.name })} className="eg-btn-ghost eg-btn-xs">تعديل</button>
                      <button type="button" onClick={() => deleteCategory(c)} disabled={catBusy}
                        className="eg-btn-danger-soft eg-btn-xs">حذف</button>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
          <p className="text-[11px] text-subtext">عند حذف التصنيف، تبقى الأدوات التي فيه بدون تصنيف.</p>
        </div>
      </Modal>

      {/* ═══ مودال تسجيل صرف ═══ */}
      <Modal open={issueOpen} onClose={() => setIssueOpen(false)} title={selected ? `صرف ${selected.name}` : "صرف أداة"} size="sm">
        <form onSubmit={submitIssue} className="space-y-4">
          <Field label="الفني" required htmlFor="issue-tech">
            <select id="issue-tech" value={issueTechId} onChange={e => setIssueTechId(e.target.value)} className="eg-select">
              <option value="">— اختر —</option>
              {technicians.map(t => (
                <option key={t.id} value={t.id}>{t.name}{t.department ? ` · ${t.department}` : ""}</option>
              ))}
            </select>
          </Field>

          {selected?.is_consumable ? (
            <Field label={`الكمية (${selected.unit}) — المتاح ${selected.stock_qty}`} required htmlFor="issue-qty">
              <input id="issue-qty" type="number" min="0" max={selected.stock_qty} step="any" value={issueQty}
                onChange={e => setIssueQty(e.target.value)} className="eg-input" />
            </Field>
          ) : (
            <Field label="القطع المتاحة" required hint="اختر القطع التي سيتم صرفها">
              {selected && itemsOf(selected.id).filter(i => i.status === "متاح").length ? (
                <div className="max-h-48 space-y-1.5 overflow-y-auto rounded-lg border border-border/60 p-2">
                  {itemsOf(selected.id).filter(i => i.status === "متاح").map(i => (
                    <label key={i.id} className="flex cursor-pointer items-center gap-2 font-mono text-xs text-text">
                      <input type="checkbox" checked={issueSerials.includes(i.id)} onChange={() => toggleIssueSerial(i.id)} />
                      {i.serial_no}
                    </label>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-subtext">لا توجد قطع متاحة للصرف</p>
              )}
            </Field>
          )}

          <Field label="ملاحظة" htmlFor="issue-note">
            <input id="issue-note" value={issueNote} onChange={e => setIssueNote(e.target.value)} className="eg-input" />
          </Field>

          <FormError>{issueError}</FormError>
          <button type="submit" disabled={issueBusy} className="eg-btn-primary w-full justify-center">
            {issueBusy && <Spinner className="size-3.5" />}
            {issueBusy ? "جارٍ الصرف..." : "تأكيد الصرف"}
          </button>
        </form>
      </Modal>

      {/* ═══ مودال أداة جديدة ═══ */}
      <Modal open={addOpen} onClose={closeAdd} title="أداة جديدة">
        <form onSubmit={addTool} className="space-y-4">
          <Field label="اسم الأداة" required>
            <input value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
              className="eg-input" placeholder="مثال: مطرقة 500 غرام" autoFocus />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="التصنيف">
              <select value={form.category_id} onChange={e => setForm(f => ({ ...f, category_id: e.target.value }))}
                className="eg-select">
                <option value="">— بدون تصنيف —</option>
                {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <div className="mt-2 flex gap-2">
                <input value={newCat} onChange={e => setNewCat(e.target.value)} className="eg-input eg-input-sm"
                  placeholder="تصنيف جديد..." aria-label="تصنيف جديد" />
                <button type="button" disabled={catBusy || !newCat.trim()} className="eg-btn-ghost eg-btn-sm shrink-0"
                  onClick={async () => {
                    const cat = await createCategory(newCat);
                    if (cat) { setForm(f => ({ ...f, category_id: String(cat.id) })); setNewCat(""); }
                  }}>
                  <Plus className="size-3.5" />إضافة
                </button>
              </div>
            </Field>
            <Field label="الوحدة">
              <input value={form.unit} onChange={e => setForm(f => ({ ...f, unit: e.target.value }))} className="eg-input" />
            </Field>
          </div>
          <Field label="النوع">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {TYPE_OPTIONS.map(o => {
                const on = form.is_consumable === o.v;
                return (
                  <button key={String(o.v)} type="button" aria-pressed={on}
                    onClick={() => setForm(f => ({ ...f, is_consumable: o.v }))}
                    className={cn(
                      "flex items-start gap-2.5 rounded-lg border px-3 py-2.5 text-start outline-none transition-colors focus-visible:ring-2 focus-visible:ring-accent/50",
                      on ? "border-accent/60 bg-accent/[0.08] ring-1 ring-accent/40" : "border-border bg-card2/60 hover:border-border-strong",
                    )}>
                    <span aria-hidden className={cn(
                      "mt-0.5 grid size-4 shrink-0 place-items-center rounded-full border transition-colors",
                      on ? "border-accent" : "border-border-strong",
                    )}>
                      {on && <span className="size-2 rounded-full bg-accent" />}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-xs font-semibold text-text">{o.label}</span>
                      <span className="block text-[11px] leading-5 text-subtext">{o.hint}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </Field>
          <Field label="القسم">
            <select value={form.department} onChange={e => setForm(f => ({ ...f, department: e.target.value }))} className="eg-select">
              <option value="">كل الأقسام</option>
              {departments.map(d => <option key={d} value={d}>{d}</option>)}
            </select>
          </Field>
          <FormError>{error}</FormError>
          <button type="submit" disabled={saving || !form.name.trim()} className="eg-btn-primary w-full">
            {saving ? <Spinner /> : <Save className="size-4" />}
            {saving ? "جارٍ الحفظ..." : "حفظ الأداة"}
          </button>
        </form>
      </Modal>
    </Page>
  );
}
