import nodemailer from "nodemailer";
import type { SupabaseClient } from "@supabase/supabase-js";
import { deptLabel } from "@/lib/roles";
import { notifyAddress } from "@/lib/email-recipient";

// ملخص التوريد اليومي لمدير كل قسم: بيجمع اللي اتوّرد في يوم معين، ويبعت لكل قسم إيميل لمديره (role = admin + department)

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// تاريخ اليوم بتوقيت القاهرة (YYYY-MM-DD)
export function cairoDate(d: Date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(d);
  const get = (t: string) => parts.find(p => p.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

type Line = { order_no: string | null; item_name: string; category: string | null; qty: number };
export type DeptSummary = { dept: string; lines: Line[]; total: number };

// كل التوريدات اللي اتسجلت في اليوم ده، مجمعة حسب قسم أمر الشراء
export async function collectDeliveries(admin: SupabaseClient, date: string): Promise<DeptSummary[]> {
  const { data, error } = await admin
    .from("purchase_item_receipts")
    .select("qty, purchase_item:purchase_items(item_name, category, purchase_order:purchase_orders(order_no, department))")
    .eq("received_on", date);
  if (error) throw new Error(error.message);

  const byDept = new Map<string, DeptSummary>();
  for (const r of data ?? []) {
    const item = Array.isArray(r.purchase_item) ? r.purchase_item[0] : r.purchase_item as any;
    const order = Array.isArray(item?.purchase_order) ? item.purchase_order[0] : item?.purchase_order;
    const dept = (order?.department ?? "").trim() || "بدون قسم";
    if (!byDept.has(dept)) byDept.set(dept, { dept, lines: [], total: 0 });
    const g = byDept.get(dept)!;
    g.lines.push({
      order_no: order?.order_no ?? null,
      item_name: item?.item_name ?? "—",
      category: item?.category ?? null,
      qty: Number(r.qty) || 0,
    });
    g.total += 1;
  }
  return Array.from(byDept.values()).sort((a, b) => deptLabel(a.dept).localeCompare(deptLabel(b.dept), "ar"));
}

// بيبعت لكل قسم عنده توريد اليوم إيميل لمديره. بيرجع تفاصيل اللي اتبعت واللي اتعدى
export async function sendDeliverySummaries(
  admin: SupabaseClient,
  date: string,
  link: string,
): Promise<{ date: string; sent: { dept: string; to: string[]; lines: number }[]; skipped: { dept: string; reason: string }[] }> {
  const groups = await collectDeliveries(admin, date);
  const sent: { dept: string; to: string[]; lines: number }[] = [];
  const skipped: { dept: string; reason: string }[] = [];
  if (groups.length === 0) return { date, sent, skipped };

  if (!process.env.GMAIL_USER || !process.env.GMAIL_APP_PASSWORD) {
    throw new Error("GMAIL_USER / GMAIL_APP_PASSWORD غير موجودين في Vercel");
  }

  const { data: managers, error: mErr } = await admin
    .from("app_users")
    .select("email, notify_email, department")
    .eq("role", "admin");
  if (mErr) throw new Error(mErr.message);

  const transporter = nodemailer.createTransport({
    service: "gmail",
    auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD },
  });

  for (const g of groups) {
    const to = Array.from(new Set(
      (managers ?? [])
        .filter(m => (m.department ?? "").toUpperCase() === g.dept.toUpperCase())
        .map(m => notifyAddress(m) as string)
        .filter(Boolean),
    ));
    if (to.length === 0) { skipped.push({ dept: g.dept, reason: "لا يوجد مدير قسم له بريد إشعارات" }); continue; }

    const label = deptLabel(g.dept);
    const subject = `توريد اليوم — ${label} — ${date}`;
    const rows = g.lines.map(l => `
      <tr>
        <td style="padding:6px 10px;border:1px solid #e5e7eb">${esc(l.order_no ? `#${l.order_no}` : "—")}</td>
        <td style="padding:6px 10px;border:1px solid #e5e7eb">${esc(l.item_name)}</td>
        <td style="padding:6px 10px;border:1px solid #e5e7eb;text-align:center">${esc(String(l.qty))} ${esc(l.category ?? "")}</td>
      </tr>`).join("");

    await transporter.sendMail({
      from: `"Electro George Factory" <${process.env.GMAIL_USER}>`,
      to,
      subject,
      text: `${subject}\nعدد البنود التي وُرِّدت:${g.lines.length}\n${g.lines.map(l => `- ${l.item_name}: ${l.qty} ${l.category ?? ""} (أمر ${l.order_no ?? "—"})`).join("\n")}\n\n${link}`,
      html: `
        <div dir="rtl" style="font-family:Tahoma,Arial,sans-serif;line-height:1.8">
          <h2 style="margin:0 0 8px">${esc(subject)}</h2>
          <p style="margin:0 0 12px">عدد البنود التي وُرِّدت: <b>${g.lines.length}</b></p>
          <table style="border-collapse:collapse;font-size:13px;margin-bottom:12px">
            <tr style="background:#f3f4f6">
              <th style="padding:6px 10px;border:1px solid #e5e7eb">أمر الشراء</th>
              <th style="padding:6px 10px;border:1px solid #e5e7eb">الصنف</th>
              <th style="padding:6px 10px;border:1px solid #e5e7eb">الكمية المستلمة</th>
            </tr>
            ${rows}
          </table>
          <a href="${link}" style="background:#10b981;color:#fff;padding:8px 16px;border-radius:8px;text-decoration:none">فتح طلبات الشراء</a>
        </div>`,
    });
    sent.push({ dept: g.dept, to, lines: g.lines.length });
  }
  return { date, sent, skipped };
}
