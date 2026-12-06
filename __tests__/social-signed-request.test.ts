import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { verifyThreadsSignedRequest } from "@/lib/social/signed-request";

afterEach(() => vi.unstubAllEnvs());

function signedRequest(secret: string, payload: Record<string, unknown>) {
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = createHmac("sha256", secret).update(encoded).digest("base64url");
  return `${signature}.${encoded}`;
}

describe("Threads signed-request callbacks", () => {
  it("validates Meta HMAC signatures and extracts the profile ID", () => {
    vi.stubEnv("THREADS_APP_SECRET", "test-secret");
    const request = signedRequest("test-secret", { algorithm: "HMAC-SHA256", user_id: "threads-profile-1", issued_at: 1700000000 });
    expect(verifyThreadsSignedRequest(request).user_id).toBe("threads-profile-1");
  });

  it("rejects altered signatures", () => {
    vi.stubEnv("THREADS_APP_SECRET", "test-secret");
    const request = signedRequest("another-secret", { algorithm: "HMAC-SHA256", user_id: "threads-profile-1" });
    expect(() => verifyThreadsSignedRequest(request)).toThrow("Invalid signed_request signature");
  });
});
