"use client";
import { Fragment } from "react";
import { ChevronLeft } from "lucide-react";
import { cn } from "@/lib/utils";
import { PRIORITY_RANK } from "@/lib/status";
import Badge from "@/components/ui/Badge";

// المشترك بين تبويبات متابعة الصاج: الأنواع والثوابت والخلايا

export type Stage = "punch" | "cut" | "bend" | "weld";
// الترتيب ده هو ترتيب التصنيع الثابت — المسار دايمًا بيتخزن بيه
export const STAGES: { key: Stage; label: string }[] = [
  { key: "punch", label: "البنش" },
  { key: "cut",   label: "المقص" },
  { key: "bend",  label: "الثني" },
  { key: "weld",  label: "اللحام" },
];
export const STAGE_LABEL = Object.fromEntries(STAGES.map(s => [s.key, s.label])) as Record<Stage, string>;

// نوع الماكينة بيحدد أنواع الأعطال بتاعتها، وstage هي المرحلة اللي بتشتغل فيها
export type MachineType = "punch" | "laser" | "shear" | "press_brake" | "welding";
export const MACHINE_TYPES: { key: MachineType; label: string; stage: Stage }[] = [
  { key: "punch",       label: "Punch",       stage: "punch" },
  { key: "laser",       label: "Laser",       stage: "cut" },
  { key: "shear",       label: "Shear",       stage: "cut" },
  { key: "press_brake", label: "Press Brake", stage: "bend" },
  { key: "welding",     label: "Welding",     stage: "weld" },
];
export const MACHINE_TYPE_LABEL = Object.fromEntries(MACHINE_TYPES.map(m => [m.key, m.label])) as Record<MachineType, string>;
export const stageOfType = (t: MachineType | "") => MACHINE_TYPES.find(m => m.key === t)?.stage ?? null;

export type WO = { wo_number: string; status: string; priority: string | null; expected_delivery: string | null };
export type QueueItem = {
  id: number;
  work_order_id: number;
  qty: number;
  description: string;
  part_no: string | null;
  sheet_steel: string | null;
  thickness: string | null;
  qty_sheet: number;
  sheet_route: Stage[] | null;
  sort_order: number | null;
  work_order?: WO | WO[] | null;
};
export type Machine = { id: number; name: string; department: string; notes: string | null; active: boolean; stage: Stage | null; machine_type: MachineType | null };
export type Substage = { id?: number; production_item_id: number; stage: string; qty_done: number };
export type StageInfo = { done: number; available: number; waiting: number; pending: number; prevStage: Stage | null };

export const getWO = (it: QueueItem): WO | undefined =>
  (Array.isArray(it.work_order) ? it.work_order[0] : it.work_order) ?? undefined;
export const routeOf = (it: QueueItem): Stage[] => it.sheet_route ?? [];
export const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/\.?0+$/, ""));
export const today = () => new Date().toISOString().slice(0, 10);
export const isLate = (it: QueueItem) => {
  const d = getWO(it)?.expected_delivery;
  return !!d && d < today();
};

// الأولوية ← تاريخ التسليم ← رقم الأمر ← ترتيب البند
export const compareItems = (a: QueueItem, b: QueueItem) => {
  const wa = getWO(a), wb = getWO(b);
  const pa = PRIORITY_RANK[wa?.priority ?? "متوسطة"] ?? 2, pb = PRIORITY_RANK[wb?.priority ?? "متوسطة"] ?? 2;
  if (pa !== pb) return pa - pb;
  const da = wa?.expected_delivery ?? "9999", db = wb?.expected_delivery ?? "9999";
  if (da !== db) return da < db ? -1 : 1;
  const na = wa?.wo_number ?? "", nb = wb?.wo_number ?? "";
  if (na !== nb) return na.localeCompare(nb);
  return (a.sort_order ?? a.id) - (b.sort_order ?? b.id);
};

// خلية أمر الشغل: الرقم + الأولوية + تاريخ التسليم (أحمر لو متأخر)
export function WoCell({ wo, late }: { wo?: WO; late: boolean }) {
  return (
    <>
      <div className="font-mono text-[13px] font-semibold text-accent">{wo?.wo_number ?? "—"}</div>
      {(wo?.priority || wo?.expected_delivery) && (
        <div className="mt-1 flex items-center gap-1.5 whitespace-nowrap">
          {wo?.priority && <Badge label={wo.priority} dot={false} />}
          {wo?.expected_delivery && (
            <span className={cn("text-[11px]", late ? "font-semibold text-danger" : "text-subtext")}>
              {late ? "متأخر · " : ""}<span className="tabular-nums">{wo.expected_delivery}</span>
            </span>
          )}
        </div>
      )}
    </>
  );
}

export function RouteChips({ route, qty, doneOf, current }: {
  route: Stage[]; qty: number; doneOf: (s: Stage) => number; current: Stage | null;
}) {
  if (route.length === 0) return <Badge label="بدون مسار" tone="warning" dot={false} />;
  return (
    <div className="flex flex-wrap items-center gap-1">
      {route.map((s, i) => {
        const done = doneOf(s);
        const full = done >= qty;
        const tone = full
          ? "bg-success/10 text-success ring-success/25"
          : done > 0 ? "bg-accent/10 text-accent ring-accent/25" : "bg-card2 text-subtext ring-border";
        return (
          <Fragment key={s}>
            {i > 0 && <ChevronLeft aria-hidden className="size-3 shrink-0 text-muted" />}
            <span
              aria-current={current === s ? "step" : undefined}
              className={cn(
                "inline-flex items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11px] leading-4 ring-1 ring-inset",
                tone,
                current === s && "font-semibold ring-accent",
              )}
            >
              {STAGE_LABEL[s]}
              <span className="tabular-nums">{fmt(done)}/{fmt(qty)}</span>
            </span>
          </Fragment>
        );
      })}
    </div>
  );
}
