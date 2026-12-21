import { createBrowserClient } from "@supabase/ssr";

// حساب "عرض فقط": بنوقف أي طلب حفظ أو تعديل من المتصفح برسالة واضحة.
// (المنع الحقيقي في الداتابيز — ده بس علشان الرسالة تبقى مفهومة بدل خطأ RLS)
let readOnlyMode = false;
export const setReadOnlyMode = (on: boolean) => {
  if (typeof window !== "undefined") readOnlyMode = on;   // على المتصفح بس (السيرفر مشترك بين المستخدمين)
};

export const READ_ONLY_MESSAGE = "حساب عرض فقط — لا يمكن الحفظ أو التعديل";
// دوال RPC بتقرا بس (مسموحة لحساب العرض)
const READ_RPCS = ["my_allowed_departments"];

const guardedFetch: typeof fetch = (input, init) => {
  if (readOnlyMode) {
    const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const isWrite = method !== "GET" && method !== "HEAD" && method !== "OPTIONS";
    const isData = url.includes("/rest/v1/") || url.includes("/storage/v1/");
    const isReadRpc = READ_RPCS.some(f => url.includes(`/rest/v1/rpc/${f}`));
    if (isWrite && isData && !isReadRpc && !url.includes("/storage/v1/object/sign/")) {
      return Promise.resolve(new Response(
        JSON.stringify({ message: READ_ONLY_MESSAGE, error: READ_ONLY_MESSAGE, code: "READ_ONLY", details: null, hint: null }),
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
