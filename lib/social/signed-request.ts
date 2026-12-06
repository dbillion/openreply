import { createHmac, timingSafeEqual } from "node:crypto";
import { requireEnv } from "@/lib/env";
export function verifyThreadsSignedRequest(value: string) {
  const [encodedSignature, encodedPayload] = value.split(".");
  if (!encodedSignature || !encodedPayload) throw new Error("Malformed signed_request");
  const signature = Buffer.from(encodedSignature, "base64url");
  const expected = createHmac("sha256", requireEnv("THREADS_APP_SECRET")).update(encodedPayload).digest();
  if (signature.length !== expected.length || !timingSafeEqual(signature, expected)) throw new Error("Invalid signed_request signature");
  const payload = JSON.parse(Buffer.from(encodedPayload, "base64url").toString("utf8")) as { algorithm?: string; user_id?: string; issued_at?: number };
  if (payload.algorithm && payload.algorithm !== "HMAC-SHA256") throw new Error("Unsupported signed_request algorithm");
  if (!payload.user_id) throw new Error("signed_request does not include user_id");
  return payload;
}
