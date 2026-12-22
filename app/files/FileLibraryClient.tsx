"use client";
import { useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import { deptLabel } from "@/lib/roles";
import Modal from "@/components/ui/Modal";
import Badge from "@/components/ui/Badge";
import EmptyState from "@/components/ui/EmptyState";
import Field from "@/components/ui/Field";
import Spinner from "@/components/ui/Spinner";
import { Page, PageHeader, PageBody } from "@/components/ui/Page";
import { SearchInput } from "@/components/ui/Filters";
import { useToast } from "@/components/ui/Toast";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { FolderOpen, FileText, Plus, Copy, ExternalLink, Pencil, Trash2, Save } from "lucide-react";
import FilesTabs from "./FilesTabs";

export type FileLink = {
  id: number; title: string; path: string; notes: string | null;
  wo_id: number | null; departments: string[];
  created_by: string | null; created_at: string; updated_at: string;
  work_order?: { wo_number: string } | null;
};

// الأقسام اللي ممكن تتاح لها الملفات
export const FILE_DEPARTMENTS = ["SHEET", "PAINT", "ELEC_ASSEMBLY", "MECH_ASSEMBLY", "DESIGN", "SUPPLYCHAIN"] as const;

const isUrl = (p: string) => /^https?:\/\//i.test(p.trim());
const fmtDate = (iso: string) => new Date(iso).toLocaleDateString("ar-EG", { year: "numeric", month: "short", day: "numeric" });

type FormState = { id: number | null; title: string; path: string; notes: string; wo_id: string; departments: string[] };
const emptyForm = (): FormState => ({ id: null, title: "", path: "", notes: "", wo_id: "", departments: [] });

export default function FileLibraryClient({
  initialLinks, wos, canManage, userNames,
}: {
  initialLinks: FileLink[];
  wos: { id: number; wo_number: string }[];
  canManage: boolean;
  userNames: Record<string, string>;
}) {
  const toast = useToast();
  const confirm = useConfirm();
  const [links, setLinks] = useState<FileLink[]>(initialLinks);
  const [search, setSearch] = useState("");
  const [deptFilter, setDeptFilter] = useState<string>("");
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [saving, setSaving] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return links.filter(l =>
      (!deptFilter || l.departments.includes(deptFilter)) &&
      (!q || l.title.toLowerCase().includes(q) || l.path.toLowerCase().includes(q)
        || (l.notes ?? "").toLowerCase().includes(q) || (l.work_order?.wo_number ?? "").toLowerCase().includes(q)));
  }, [links, search, deptFilter]);

  const deptCounts = useMemo(() => {
    const m = new Map<string, number>();
    links.forEach(l => l.departments.forEach(d => m.set(d, (m.get(d) ?? 0) + 1)));
    return m;
  }, [links]);

  const copyPath = async (p: string) => {
    try {
      await navigator.clipboard.writeText(p);
      toast.success("تم نسخ المسار — الصقه في مستكشف الملفات");
    } catch {
      toast.error("تعذّر النسخ — انسخ المسار يدويًا");
    }
  };

  const openAdd = () => { setForm(emptyForm()); setOpen(true); };
  const openEdit = (l: FileLink) => {
    setForm({ id: l.id, title: l.title, path: l.path, notes: l.notes ?? "", wo_id: l.wo_id ? String(l.wo_id) : "", departments: [...l.departments] });
    setOpen(true);
  };
  const toggleDept = (d: string) => setForm(f => ({
    ...f, departments: f.departments.includes(d) ? f.departments.filter(x => x !== d) : [...f.departments, d],
  }));
  const allDepts = FILE_DEPARTMENTS.every(d => form.departments.includes(d));
  const valid = !!form.title.trim() && !!form.path.trim() && form.departments.length > 0;

  const save = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!valid || saving) return;
    setSaving(true);
    const payload = {
      title: form.title.trim(),
      path: form.path.trim(),
      notes: form.notes.trim() || null,
      wo_id: form.wo_id ? parseInt(form.wo_id) : null,
      departments: form.departments,
    };
    const q = form.id
      ? supabase.from("file_links").update(payload).eq("id", form.id)
      : supabase.from("file_links").insert(payload);
    const { data, error } = await q.select("*, work_order:work_orders(wo_number)").single();
    setSaving(false);
    if (error) { toast.error(error.message); return; }
    const row = data as FileLink;
    setLinks(prev => form.id ? prev.map(l => (l.id === row.id ? row : l)) : [row, ...prev]);
    setOpen(false);
    toast.success(form.id ? "تم تعديل الملف" : `تمت إضافة الملف — متاح لـ ${row.departments.map(deptLabel).join("، ")}`);
  };

  const remove = async (l: FileLink) => {
    if (!(await confirm({ title: "حذف الملف؟", message: `هيتشال «${l.title}» من المكتبة لكل الأقسام. الملف نفسه على السيرفر مش هيتمسح.`, tone: "danger", confirmText: "حذف" }))) return;
    const { error } = await supabase.from("file_links").delete().eq("id", l.id);
    if (error) { toast.error(error.message); return; }
    setLinks(prev => prev.filter(x => x.id !== l.id));
    toast.success("تم حذف الملف من المكتبة");
  };

  return (
    <Page width="6xl">
      <PageHeader
        title="الملفات"
        icon={FolderOpen}
        subtitle={<span className="tabular-nums">{filtered.length === links.length ? `${links.length} ملف` : `${filtered.length} من ${links.length} ملف`}</span>}
        actions={<>
          <SearchInput value={search} onChange={setSearch} placeholder="بحث بالاسم أو المسار أو الأمر" className="w-full sm:w-64" />
          {canManage && (
            <button onClick={openAdd} className="eg-btn-primary eg-btn-sm"><Plus className="size-3.5" />إضافة ملف</button>
          )}
        </>}
        tabs={<FilesTabs current="library" />}
      >
        {deptCounts.size > 1 && (
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <button type="button" onClick={() => setDeptFilter("")}
              className={cn("eg-chip", !deptFilter && "eg-chip-active")}>كل الأقسام</button>
            {FILE_DEPARTMENTS.filter(d => deptCounts.has(d)).map(d => (
              <button key={d} type="button" onClick={() => setDeptFilter(d === deptFilter ? "" : d)}
                className={cn("eg-chip", deptFilter === d && "eg-chip-active")}>
                {deptLabel(d)} <span className="tabular-nums opacity-70">{deptCounts.get(d)}</span>
              </button>
            ))}
          </div>
        )}
      </PageHeader>

      <PageBody>
        <div className="eg-card overflow-hidden !p-0">
          {filtered.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="eg-table min-w-[860px]">
                <thead>
                  <tr>
                    <th>الملف</th>
                    <th>المسار</th>
                    <th>الأقسام</th>
                    <th className="w-28">أُضيف</th>
                    <th className="w-28"><span className="sr-only">إجراء</span></th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map(l => (
                    <tr key={l.id}>
                      <td className="max-w-[260px]">
                        <div className="flex items-center gap-2">
                          <FileText aria-hidden className="size-4 shrink-0 text-muted" />
                          <span className="font-medium text-text">{l.title}</span>
                        </div>
                        {(l.work_order?.wo_number || l.notes) && (
                          <div className="mt-0.5 text-[11px] text-subtext">
                            {l.work_order?.wo_number && <span className="font-mono font-semibold text-accent">{l.work_order.wo_number}</span>}
                            {l.work_order?.wo_number && l.notes && " · "}
                            {l.notes}
                          </div>
                        )}
                      </td>
                      <td className="max-w-[320px]">
                        <div className="flex items-center gap-1">
                          <code dir="ltr" title={l.path}
                            className="block min-w-0 flex-1 truncate rounded bg-card2 px-1.5 py-0.5 text-left font-mono text-[12px] text-text">
                            {l.path}
                          </code>
                          <button type="button" onClick={() => copyPath(l.path)} className="eg-btn-ghost eg-btn-xs" title="نسخ المسار" aria-label={`نسخ مسار ${l.title}`}>
                            <Copy className="size-3.5" />
                          </button>
                          {isUrl(l.path) && (
                            <a href={l.path} target="_blank" rel="noopener noreferrer" className="eg-btn-ghost eg-btn-xs" title="فتح" aria-label={`فتح ${l.title}`}>
                              <ExternalLink className="size-3.5" />
                            </a>
                          )}
                        </div>
                      </td>
                      <td>
                        <div className="flex flex-wrap gap-1">
                          {l.departments.map(d => <Badge key={d} label={deptLabel(d)} tone="neutral" dot={false} className="text-[11px]" />)}
                        </div>
                      </td>
                      <td className="text-[12px] text-subtext">
                        <div className="tabular-nums">{fmtDate(l.created_at)}</div>
                        {l.created_by && userNames[l.created_by] && <div className="truncate">{userNames[l.created_by]}</div>}
                      </td>
                      <td className="text-end">
                        {canManage && (
                          <div className="flex justify-end gap-1">
                            <button type="button" onClick={() => openEdit(l)} className="eg-btn-ghost eg-btn-xs" title="تعديل" aria-label={`تعديل ${l.title}`}>
                              <Pencil className="size-3.5" />
                            </button>
                            <button type="button" onClick={() => remove(l)} className="eg-btn-ghost eg-btn-xs text-danger" title="حذف" aria-label={`حذف ${l.title}`}>
                              <Trash2 className="size-3.5" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState
              icon={FolderOpen}
              message={links.length ? "لا توجد ملفات مطابقة" : "لا توجد ملفات متاحة"}
              description={!links.length
                ? (canManage ? "أضف مسار ملف واختار الأقسام اللي تشوفه." : "الملفات بتظهر هنا لما مكتب التصميم يتيحها لقسمك.")
                : undefined}
              action={search || deptFilter
                ? <button onClick={() => { setSearch(""); setDeptFilter(""); }} className="eg-btn-ghost eg-btn-sm">مسح البحث</button>
                : canManage && !links.length
                  ? <button onClick={openAdd} className="eg-btn-primary eg-btn-sm"><Plus className="size-3.5" />إضافة ملف</button>
                  : undefined}
            />
          )}
        </div>
      </PageBody>

      {canManage && (
        <Modal open={open} onClose={() => setOpen(false)} title={form.id ? "تعديل ملف" : "إضافة ملف"}
          description="الملف مش بيترفع — بيتسجل مساره بس، والأقسام المختارة بتشوفه.">
          <form onSubmit={save} className="space-y-4">
            <Field label="اسم الملف" required>
              <input value={form.title} onChange={e => setForm(f => ({ ...f, title: e.target.value }))}
                className="eg-input" placeholder="مثال: مخطط كهربي لوحة رئيسية" autoFocus />
            </Field>
            <Field label="مسار الملف" required hint="مسار على السيرفر/الشبكة أو لينك، مثال: \\server\design\WO2026\panel.pdf">
              <input value={form.path} onChange={e => setForm(f => ({ ...f, path: e.target.value }))}
                dir="ltr" className="eg-input text-left font-mono text-[13px]" placeholder="\\server\share\folder\file.pdf" />
            </Field>
            <Field label={<span className="flex items-center justify-between gap-2">
                <span>الأقسام اللي تشوف الملف <span className="text-danger">*</span></span>
                <button type="button" className="eg-link text-[11px]"
                  onClick={() => setForm(f => ({ ...f, departments: allDepts ? [] : [...FILE_DEPARTMENTS] }))}>
                  {allDepts ? "إلغاء الكل" : "كل الأقسام"}
                </button>
              </span>}
              hint={form.departments.length === 0 ? <span className="text-warning">اختار قسم واحد على الأقل</span> : `${form.departments.length} قسم`}>
              <div className="grid grid-cols-2 gap-1 rounded-lg border border-border/70 bg-card2/40 p-1.5 sm:grid-cols-3">
                {FILE_DEPARTMENTS.map(d => {
                  const on = form.departments.includes(d);
                  return (
                    <label key={d} className={cn("flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-sm transition-colors",
                      on ? "bg-accent/10 text-text" : "text-subtext hover:bg-card3/60 hover:text-text")}>
                      <input type="checkbox" checked={on} onChange={() => toggleDept(d)} />
                      {deptLabel(d)}
                    </label>
                  );
                })}
              </div>
            </Field>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="أمر العمل (اختياري)">
                <select value={form.wo_id} onChange={e => setForm(f => ({ ...f, wo_id: e.target.value }))} className="eg-select">
                  <option value="">— بدون —</option>
                  {wos.map(w => <option key={w.id} value={w.id}>{w.wo_number}</option>)}
                </select>
              </Field>
              <Field label="ملاحظات (اختياري)">
                <input value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} className="eg-input" />
              </Field>
            </div>
            <button type="submit" disabled={saving || !valid} className="eg-btn-primary w-full">
              {saving ? <Spinner /> : form.id ? <Save className="size-4" /> : <Plus className="size-4" />}
              {saving ? "جارٍ الحفظ..." : form.id ? "حفظ التعديل" : "إضافة الملف"}
            </button>
          </form>
        </Modal>
      )}
    </Page>
  );
}
