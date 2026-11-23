"use client";
import { useState } from "react";

type Item = { code: string; part: string; desc: string; supplier: string; unit: string; qty: number; avg: number; recv: number };
type Totals = { inserted: number; skipped: number; failed: { code: string; error: string }[] };

const BATCH = 100;

export default function TempUploadClient() {
  const [items, setItems] = useState<Item[] | null>(null);
  const [fileName, setFileName] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(0);
  const [totals, setTotals] = useState<Totals>({ inserted: 0, skipped: 0, failed: [] });
  const [error, setError] = useState("");
  const [updateMode, setUpdateMode] = useState(false);

  const onFile = async (file: File | undefined) => {
    setError(""); setTotals({ inserted: 0, skipped: 0, failed: [] }); setDone(0);
    if (!file) return;
    try {
      const parsed = JSON.parse((await file.text()).replace(/^﻿/, ""));
      if (!Array.isArray(parsed)) throw new Error("الملف لازم يكون مصفوفة أصناف");
      setItems(parsed as Item[]);
      setFileName(file.name);
    } catch (e) {
      setItems(null);
      setError(e instanceof Error ? e.message : "ملف غلط");
    }
  };

  const run = async () => {
    if (!items || busy) return;
    setBusy(true); setError("");
    const acc: Totals = { inserted: 0, skipped: 0, failed: [] };
    try {
      for (let i = 0; i < items.length; i += BATCH) {
        const chunk = items.slice(i, i + BATCH);
        const res = await fetch("/api/warehouse/temp-upload", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ mode: updateMode ? "update" : "create", items: chunk }),
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error ?? `فشل الدفعة من ${i + 1}`);
        acc.inserted += (json.inserted ?? json.updated ?? []).length;
        acc.skipped += (json.skipped ?? json.notFound ?? []).length;
        acc.failed.push(...json.failed);
        setDone(Math.min(i + BATCH, items.length));
        setTotals({ ...acc, failed: [...acc.failed] });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "حصل خطأ");
    } finally {
      setBusy(false);
    }
  };

  const pct = items?.length ? Math.round((done / items.length) * 100) : 0;

  return (
    <main className="mx-auto max-w-2xl space-y-4 p-6 text-sm">
      <h1 className="text-lg font-semibold">رفع أصناف الجرد (مؤقت)</h1>
      <input type="file" accept=".json,application/json" onChange={e => onFile(e.target.files?.[0])} disabled={busy} />
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={updateMode} onChange={e => setUpdateMode(e.target.checked)} disabled={busy} />
        تحديث الأصناف الموجودة (الأسعار والأسماء والتواريخ) بدل الإضافة
      </label>
      {fileName && <p>الملف: {fileName} · أصناف: {items?.length ?? 0}</p>}
      {error && <p role="alert" className="text-red-600">{error}</p>}
      <button type="button" onClick={run} disabled={!items || busy} className="eg-btn-primary eg-btn-sm">
        {busy ? "جاري الرفع..." : "ابدأ الرفع"}
      </button>
      {(busy || done > 0) && (
        <div className="space-y-2">
          <div className="h-2 w-full rounded bg-card2"><div className="h-2 rounded bg-accent-solid" style={{ width: `${pct}%` }} /></div>
          <p>تم {done} من {items?.length ?? 0} ({pct}%)</p>
          <p>اتسجل: {totals.inserted} · اتعدّى (موجود): {totals.skipped} · فشل: {totals.failed.length}</p>
          {totals.failed.length > 0 && (
            <ul className="max-h-60 list-disc overflow-auto ps-5 text-red-600">
              {totals.failed.map(f => <li key={f.code}>{f.code}: {f.error}</li>)}
            </ul>
          )}
        </div>
      )}
    </main>
  );
}
