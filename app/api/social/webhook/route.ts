import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/client";
import { verifyWebhookSignature } from "@/lib/meta/webhook";
import { getDMQueue, SOCIAL_COMMENT_JOB_NAME, SOCIAL_MESSAGE_JOB_NAME } from "@/lib/queue/client";
import { parseFacebookMessengerEvents, parseSocialCommentEvents } from "@/lib/social/webhook";

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  if (params.get("hub.mode") === "subscribe" && params.get("hub.verify_token") === process.env.WEBHOOK_VERIFY_TOKEN) {
    return new NextResponse(params.get("hub.challenge") ?? "", { status: 200 });
  }
  return NextResponse.json({ success: false, error: "Verification failed" }, { status: 403 });
}

export async function POST(request: NextRequest) {
  const rawBody = await request.text();
  if (!verifyWebhookSignature(rawBody, request.headers.get("x-hub-signature-256"))) return NextResponse.json({ success: false, error: "Invalid signature" }, { status: 401 });
  let payload: unknown;
  try { payload = JSON.parse(rawBody); } catch { return NextResponse.json({ success: false, error: "Invalid JSON" }, { status: 400 }); }

  try {
    const queue = getDMQueue();
    const comments = parseSocialCommentEvents(payload);
    for (const event of comments) {
      const account = await prisma.socialAccount.findFirst({ where: { platform: event.platform, platformAccountId: event.accountId }, select: { id: true } });
      if (!account) continue;
      await queue.add(SOCIAL_COMMENT_JOB_NAME, { socialAccountId: account.id, ...event }, {
        jobId: `social_comment_${event.platform}_${Buffer.from(event.accountId).toString("base64url")}_${Buffer.from(event.interactionId).toString("base64url")}`,
      });
    }

    const messages = parseFacebookMessengerEvents(payload);
    for (const event of messages) {
      const account = await prisma.socialAccount.findFirst({ where: { platform: "FACEBOOK_PAGE", platformAccountId: event.pageId }, select: { id: true } });
      if (!account) continue;
      await queue.add(SOCIAL_MESSAGE_JOB_NAME, { socialAccountId: account.id, ...event }, {
        jobId: `social_message_${Buffer.from(event.pageId).toString("base64url")}_${Buffer.from(event.messageId).toString("base64url")}`,
      });
    }

    await prisma.webhookEvent.create({ data: { object: "social", payload: payload as object, status: "PROCESSED", processedAt: new Date() } });
    return NextResponse.json({ success: true, queuedComments: comments.length, queuedMessages: messages.length });
  } catch (error) {
    const reason = error instanceof Error ? error.message : "Unknown social webhook error";
    await prisma.operationalEvent.create({ data: { source: "SYSTEM", level: "ERROR", message: "Social webhook queueing failed", payload: { reason } } }).catch(() => {});
    return NextResponse.json({ success: false, error: "Webhook processing failed" }, { status: 500 });
  }
}
