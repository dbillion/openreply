import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/client";
import { verifyThreadsSignedRequest } from "@/lib/social/signed-request";
export async function POST(request: NextRequest) {
  try {
    const signedRequest = (await request.formData()).get("signed_request");
    if (typeof signedRequest !== "string") return NextResponse.json({ success: false }, { status: 400 });
    const payload = verifyThreadsSignedRequest(signedRequest);
    await prisma.socialAccount.deleteMany({ where: { platform: "THREADS", platformAccountId: payload.user_id } });
    return new NextResponse("OK", { status: 200 });
  } catch { return NextResponse.json({ success: false }, { status: 400 }); }
}
