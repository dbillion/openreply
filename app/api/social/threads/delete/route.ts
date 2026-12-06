import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/client";
import { getBaseUrl } from "@/lib/env";
import { verifyThreadsSignedRequest } from "@/lib/social/signed-request";
export async function POST(request: NextRequest) {
  try {
    const signedRequest = (await request.formData()).get("signed_request");
    if (typeof signedRequest !== "string") return NextResponse.json({ error: "Missing signed_request" }, { status: 400 });
    const payload = verifyThreadsSignedRequest(signedRequest);
    await prisma.socialAccount.deleteMany({ where: { platform: "THREADS", platformAccountId: payload.user_id } });
    const confirmationCode = randomUUID();
    return NextResponse.json({ url: `${getBaseUrl()}/data-deletion?confirmation_code=${encodeURIComponent(confirmationCode)}`, confirmation_code: confirmationCode });
  } catch { return NextResponse.json({ error: "Invalid data deletion request" }, { status: 400 }); }
}
