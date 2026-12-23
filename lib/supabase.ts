import { createBrowserClient } from "@supabase/ssr";

// حساب "عرض فقط": بنوقف أي طلب حفظ أو تعديل من المتصفح برسالة واضحة.
// (المنع الحقيقي في الداتابيز — ده بس علشان الرسالة تبقى مفهومة بدل خطأ RLS)
let readOnlyMode = false;
let pushAllowed = false;   // النقل: عرض فقط ما عدا تفعيل الإشعارات على جهازه (070)
let plannerMode = false;   // التخطيط: عرض فقط ما عدا بيانات أوامر العمل
export const setReadOnlyMode = (on: boolean, planner = false, allowPush = false) => {
  if (typeof window === "undefined") return;   // على المتصفح بس (السيرفر مشترك بين المستخدمين)
  readOnlyMode = on;
  plannerMode = planner;
  pushAllowed = allowPush;
};

export const READ_ONLY_MESSAGE = "حساب عرض فقط — لا يمكن الحفظ أو التعديل";
export const PLANNER_MESSAGE = "حساب التخطيط يعدّل بيانات أوامر العمل فقط";
// اللي التخطيط مسموحله يكتب فيه (لازم يفضل زي 065 في الداتابيز)
const PLANNER_WRITES = /\/rest\/v1\/(work_orders|work_order_items|wo_production_items|wo_bom_items|rpc\/set_item_department_status|rpc\/set_total_bom)(\?|$)/;
// دوال RPC بتقرا بس (مسموحة لحساب العرض)
const READ_RPCS = ["my_allowed_departments"];

const guardedFetch: typeof fetch = (input, init) => {
  if (readOnlyMode) {
    const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const isWrite = method !== "GET" && method !== "HEAD" && method !== "OPTIONS";
    const isData = url.includes("/rest/v1/") || url.includes("/storage/v1/");
    const isReadRpc = READ_RPCS.some(f => url.includes(`/rest/v1/rpc/${f}`));
    if (isWrite && isData && !isReadRpc && !url.includes("/storage/v1/object/sign/")
        && !(pushAllowed && url.includes("/rest/v1/push_subscriptions"))
        && !(plannerMode && PLANNER_WRITES.test(url))) {
      const message = plannerMode ? PLANNER_MESSAGE : READ_ONLY_MESSAGE;
      return Promise.resolve(new Response(
        JSON.stringify({ message, error: message, code: "READ_ONLY", details: null, hint: null }),
        { status: 403, headers: { "Content-Type": "application/json" } },
      ));
    }
  }
  return fetch(input, init);
};

export const supabase = createBrowserClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  { global: { fetch: guardedFetch } },
);
