"use client";
import { useState } from "react";
import { Page, PageHeader, PageBody } from "@/components/ui/Page";
import { useToast } from "@/components/ui/Toast";
import { Upload } from "lucide-react";

type Row = {
  code: string; part_no: string; name: string; supplier_brand: string;
  unit: string; qty: number; price: number; receiving_date: string;
};

// قراءة CSV (بيدعم الاقتباس والسطور داخل الخانات والـ BOM)
function parseCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, "");
  const rows: string[][] = [];
  let row: string[] = [], cell = "", inQ = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQ) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') inQ = false;
      else cell += ch;
    } else if (ch === '"') inQ = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some(c => c.trim() !== "")) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some(c => c.trim() !== "")) rows.push(row);
  return rows;
}

export default function ImportClient() {
  const toast = useToast();
  const [rows, setRows] = useState<Row[]>([]);
  const [fileName, setFileName] = useState("");
  const [busy, setBusy] = useState(false);
  const [parseError, setParseError] = useState("");

  const onFile = async (file: File | undefined) => {
    setParseError(""); setRows([]);
    if (!file) return;
    setFileName(file.name);
    const grid = parseCsv(await file.text());
    const head = (grid[0] ?? []).map(h => h.trim().toLowerCase());
    const need = ["code", "part_no", "name", "supplier_brand", "unit", "qty", "price", "receiving_date"];
    const missing = need.filter(k => !head.includes(k));
    if (missing.length) { setParseError(`أعمدة ناقصة في الملف: ${missing.join("، ")}`); return; }
    const ix = Object.fromEntries(need.map(k => [k, head.indexOf(k)])) as Record<string, number>;
    const parsed: Row[] = grid.slice(1).map(c => ({
      code: (c[ix.code] ?? "").trim().toUpperCase(),
      part_no: c[ix.part_no] ?? "",
      name: c[ix.name] ?? "",
      supplier_brand: c[ix.supplier_brand] ?? "",
      unit: (c[ix.unit] ?? "").trim(),
      qty: Number(c[ix.qty]),
      price: Number(c[ix.price]),
      receiving_date: (c[ix.receiving_date] ?? "").trim(),
    }));
    setRows(parsed);
  };

  const submit = async () => {
    if (rows.length === 0 || busy) return;
    if (!window.confirm(`هيتسجل ${rows.length} صنف مع رصيدهم الافتتاحي في المخزن الرئيسي. متعملش ده غير مرة واحدة. تكمل؟`)) return;
    setBusy(true);
    try {
      const res = await fetch("/api/warehouse/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rows }),
      });
      const json = await res.json();
      if (!res.ok) { toast.error(json.error ?? "تعذّر الاستيراد"); return; }
      toast.success(`تم استيراد ${json.items} صنف`);
      setRows([]); setFileName("");
    } catch {
      toast.error("تعذّر الاتصال، حاول تاني");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Page width="6xl">
      <PageHeader title="استيراد الأصناف" icon={Upload} subtitle="ملف CSV بالأصناف والكميات والأسعار" />
      <PageBody>
        <div className="eg-card space-y-3 p-4">
          <p className="text-sm text-subtext">
            الأعمدة المطلوبة: code, part_no, name, supplier_brand, unit, qty, price, receiving_date (YYYY-MM-DD).
          </p>
          <input type="file" accept=".csv,text/csv" onChange={e => onFile(e.target.files?.[0])}
            className="text-sm" aria-label="ملف الأصناف" />
          {parseError && <p className="text-sm text-danger">{parseError}</p>}
          {rows.length > 0 && (
            <>
              <p className="text-sm">
                <span className="font-semibold">{fileName}</span>: {rows.length} صف جاهز للاستيراد
              </p>
              <div className="max-h-64 overflow-auto rounded-lg border border-border">
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-card">
                    <tr>{["الكود", "الاسم", "المورد", "الوحدة", "الكمية", "السعر"].map(h => <th key={h} className="px-2 py-1 text-right">{h}</th>)}</tr>
                  </thead>
                  <tbody>
                    {rows.slice(0, 20).map((r, i) => (
                      <tr key={i} className="border-t border-border/50">
                        <td className="px-2 py-1">{r.code}</td>
                        <td className="px-2 py-1">{r.name}</td>
                        <td className="px-2 py-1">{r.supplier_brand}</td>
                        <td className="px-2 py-1">{r.unit}</td>
                        <td className="px-2 py-1 tabular-nums">{r.qty}</td>
                        <td className="px-2 py-1 tabular-nums">{r.price}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="text-xs text-subtext">أول 20 صف بس للمعاينة.</p>
              <button type="button" onClick={submit} disabled={busy} className="eg-btn-primary eg-btn-sm">
                {busy ? "جاري الاستيراد..." : "استيراد الأصناف والرصيد"}
              </button>
            </>
          )}
        </div>
      </PageBody>
    </Page>
  );
}
