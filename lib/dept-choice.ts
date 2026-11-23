// اختيار القسم للسكرتير بعد كل تسجيل دخول.
// الاختيار بيتخزن في cookie مرتبط بـ session_id بتاع الدخول (مش بالتوكن، عشان التوكن بيتجدد كل ساعة).
// لما يعمل logout ويدخل تاني، session_id بيتغير والاختيار بيتطلب من جديد.

export const DEPT_CHOICE_COOKIE = "eg_dept_ok";

function base64UrlDecode(input: string): string {
  const b64 = input.replace(/-/g, "+").replace(/_/g, "/");
  const padded = b64 + "===".slice((b64.length + 3) % 4);
  return atob(padded);
}

// بنقرأ session_id من الـ access token (من غير ما نتحقق من التوقيع، لأن الـ getUser بيتحقق منه قبلها)
export function sessionIdFromAccessToken(token: string): string | null {
  try {
    const payload = JSON.parse(base64UrlDecode(token.split(".")[1]));
    return typeof payload.session_id === "string" ? payload.session_id : null;
  } catch {
    return null;
  }
}

export async function choiceValueFor(sessionId: string): Promise<string> {
  const data = new TextEncoder().encode(`eg-dept:${sessionId}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, "0")).join("");
}
