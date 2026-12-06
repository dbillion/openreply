import { prisma } from "@/lib/db/client";
import { matchKeywords } from "@/lib/utils/keyword-matcher";
import { socialToken, sendFacebookCommentReply, sendFacebookMessage, sendFacebookPrivateCommentReply, sendThreadsReply } from "@/lib/social/meta";
import type { ProcessSocialCommentJob, ProcessSocialMessageJob } from "@/lib/queue/client";

export async function processSocialComment(job: ProcessSocialCommentJob) {
  const account = await prisma.socialAccount.findFirst({ where: { id: job.socialAccountId, platform: job.platform, platformAccountId: job.accountId } });
  if (!account) return;
  const automations = await prisma.socialAutomation.findMany({ where: { socialAccountId: account.id, workspaceId: account.workspaceId, isActive: true, OR: [{ targetPostId: job.parentId }, { targetPostId: null }] }, orderBy: { createdAt: "asc" } });
  const token = socialToken(account.accessToken);
  for (const automation of automations) {
    const match = automation.matchAnyWord ? { matched: true, matchedKeyword: null } : matchKeywords(job.text, automation.keywords, automation.wholeWordMatch);
    if (!match.matched) continue;
    const where = { automationId_interactionId: { automationId: automation.id, interactionId: job.interactionId } };
    let log = await prisma.socialInteractionLog.findUnique({ where });
    if (log?.status === "SENT") continue;
    if (!log) {
      try {
        log = await prisma.socialInteractionLog.create({ data: { workspaceId: account.workspaceId, socialAccountId: account.id, automationId: automation.id, interactionId: job.interactionId, interactionType: "COMMENT", messageText: job.text, matchedKeyword: match.matchedKeyword } });
      } catch (error) {
        if ((error as { code?: string })?.code !== "P2002") throw error;
        log = await prisma.socialInteractionLog.findUnique({ where });
      }
    }
    if (!log) continue;
    const errors: string[] = [];
    if (automation.publicReplyEnabled && automation.publicReplyMessage && !log.publicReplySentAt) {
      try {
        if (job.platform === "FACEBOOK_PAGE") await sendFacebookCommentReply(token, job.interactionId, automation.publicReplyMessage);
        else await sendThreadsReply(token, account.platformAccountId, job.interactionId, automation.publicReplyMessage);
        await prisma.socialInteractionLog.update({ where, data: { publicReplySentAt: new Date() } });
      } catch (error) { errors.push(`Public reply: ${error instanceof Error ? error.message : "send failed"}`); }
    }
    if (job.platform === "FACEBOOK_PAGE" && automation.privateReplyEnabled && automation.privateReplyMessage && !log.privateReplySentAt) {
      try {
        await sendFacebookPrivateCommentReply(account.platformAccountId, token, job.interactionId, automation.privateReplyMessage);
        await prisma.socialInteractionLog.update({ where, data: { privateReplySentAt: new Date() } });
      } catch (error) { errors.push(`Private reply: ${error instanceof Error ? error.message : "send failed"}`); }
    }
    await prisma.socialInteractionLog.update({ where, data: { status: errors.length ? "PARTIAL_OR_FAILED" : "SENT", errorMessage: errors.length ? errors.join("; ").slice(0, 1000) : null } });
    if (errors.length) throw new Error(errors.join("; "));
  }
}

export async function processSocialMessage(job: ProcessSocialMessageJob) {
  const account = await prisma.socialAccount.findFirst({ where: { id: job.socialAccountId, platform: "FACEBOOK_PAGE", platformAccountId: job.pageId } });
  if (!account) return;
  const automations = await prisma.socialAutomation.findMany({ where: { socialAccountId: account.id, workspaceId: account.workspaceId, isActive: true, privateReplyEnabled: true, privateReplyMessage: { not: null } } });
  const token = socialToken(account.accessToken);
  for (const automation of automations) {
    const match = automation.matchAnyWord ? { matched: true, matchedKeyword: null } : matchKeywords(job.text, automation.keywords, automation.wholeWordMatch);
    if (!match.matched || !automation.privateReplyMessage) continue;
    const where = { automationId_interactionId: { automationId: automation.id, interactionId: job.messageId } };
    let log = await prisma.socialInteractionLog.findUnique({ where });
    if (log?.status === "SENT") continue;
    if (!log) {
      try {
        log = await prisma.socialInteractionLog.create({ data: { workspaceId: account.workspaceId, socialAccountId: account.id, automationId: automation.id, interactionId: job.messageId, interactionType: "MESSENGER_MESSAGE", messageText: job.text, matchedKeyword: match.matchedKeyword } });
      } catch (error) {
        if ((error as { code?: string })?.code !== "P2002") throw error;
        log = await prisma.socialInteractionLog.findUnique({ where });
      }
    }
    if (!log?.privateReplySentAt) {
      try {
        await sendFacebookMessage(job.pageId, token, job.senderId, automation.privateReplyMessage);
        await prisma.socialInteractionLog.update({ where, data: { status: "SENT", privateReplySentAt: new Date(), errorMessage: null } });
      } catch (error) {
        await prisma.socialInteractionLog.update({ where, data: { status: "FAILED", errorMessage: (error instanceof Error ? error.message : "send failed").slice(0, 1000) } });
        throw error;
      }
    }
  }
}
