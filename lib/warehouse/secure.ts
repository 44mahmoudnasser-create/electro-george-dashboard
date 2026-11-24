import crypto from "crypto";

// تشفير السعر (AES-256-GCM). المفتاح في متغير البيئة WH_PRICE_KEY (32 بايت بصيغة base64).
// السيرفر بس هو اللي بيشفّر ويفك، والداتابيز بتخزن النص المشفّر بس.

function key(): Buffer {
  const raw = process.env.WH_PRICE_KEY;
  if (!raw) throw new Error("WH_PRICE_KEY غير موجود في البيئة");
  const buf = Buffer.from(raw, "base64");
  if (buf.length !== 32) throw new Error("يجب أن يكون WH_PRICE_KEY 32 بايتًا بصيغة base64");
  return buf;
}

export function encryptValue(plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, enc]).toString("base64");
}

export function decryptValue(payload: string): string {
  const buf = Buffer.from(payload, "base64");
  const iv = buf.subarray(0, 12);
  const tag = buf.subarray(12, 28);
  const enc = buf.subarray(28);
  const decipher = crypto.createDecipheriv("aes-256-gcm", key(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(enc), decipher.final()]).toString("utf8");
}
