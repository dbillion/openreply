import { z } from "zod";
import { prisma } from "@/lib/db/client";
import { getWorkspaceInstagramAccount } from "@/lib/instagram-accounts";
import { createInstagramContext, getConversations, getConversationMessages, getUserMedia } from "@/lib/instagram/provider";
import { getWorkerHealth } from "@/lib/ops/worker-health";
import { ApiError } from "./http";
import type { ServiceContext } from "./auth";

const accountInput = z.object({ instagramAccountId: z.string().min(1).max(100).optional() }).strict();
const limitInput = z.object({ limit: z.number().int().min(1).max(100).optional().default(25) }).strict();
const idInput = z.object({ id: z.string().min(1).max(100) }).strict();
const accountIdInput = z.object({ instagramAccountId: z.string().min(1).max(100).optional(), limit: z.number().int().min(1).max(50).optional().default(25) }).strict();

export const extendedToolDefinitions = [
  { name: "get_campaign_delivery_report", description: "Return workspace-scoped delivery outcomes for a campaign: comment count, DM sends/failures, public reply sends/failures, status breakdown and raw tracked-link clicks. Counts are not unique recipients.", inputSchema: { type: "object", properties: { id: { type: "string", minLength: 1, maxLength: 100 } }, required: ["id"], additionalProperties: false }, scope: "campaigns:read" },
  { name: "get_recent_comments", description: "List recent Instagram comments that triggered OpenReply campaign processing (stored comment records), not every comment on Instagram. Workspace-scoped; optional account and campaign filters.", inputSchema: { type: "object", properties: { instagramAccountId: { type: "string" }, campaignId: { type: "string" }, limit: { type: "integer", minimum: 1, maximum: 100 } }, additionalProperties: false }, scope: "campaigns:read" },
  { name: "list_instagram_conversations", description: "List recent Instagram DM conversations for a connected account. Requires instagram:read; message sending is not exposed.", inputSchema: { type: "object", properties: { instagramAccountId: { type: "string" } }, additionalProperties: false }, scope: "instagram:read" },
  { name: "get_conversation_messages", description: "Read the recent messages in one Instagram DM conversation. Requires instagram:read; does not send or modify messages.", inputSchema: { type: "object", properties: { conversationId: { type: "string", minLength: 1, maxLength: 200 }, instagramAccountId: { type: "string" } }, required: ["conversationId"], additionalProperties: false }, scope: "instagram:read" },
  { name: "list_instagram_posts", description: "List recent Instagram media for a connected account, with a bounded page size. Requires instagram:read.", inputSchema: { type: "object", properties: { instagramAccountId: { type: "string" }, limit: { type: "integer", minimum: 1, maximum: 50 } }, additionalProperties: false }, scope: "instagram:read" },
  { name: "get_worker_health", description: "Read a sanitized summary of the DM worker heartbeat. Hostname, process identifiers and cross-workspace worker alerts are not exposed. Requires operations:read.", inputSchema: { type: "object", properties: {}, additionalProperties: false }, scope: "operations:read" },
  { name: "get_recent_delivery_errors", description: "Read recent failed DM/public-reply deliveries and failed webhook events for this workspace. Requires operations:read.", inputSchema: { type: "object", properties: { limit: { type: "integer", minimum: 1, maximum: 100 } }, additionalProperties: false }, scope: "operations:read" },
] as const;

async function getAccount(context: ServiceContext, instagramAccountId?: string) {
  const account = await getWorkspaceInstagramAccount(context.workspaceId, instagramAccountId);
  if (!account) throw new ApiError("Instagram account not found in this workspace", 404);
  return account;
}

export async function callExtendedTool(context: ServiceContext, name: string, args: unknown) {
  if (name === "get_campaign_delivery_report") {
    const parsed = idInput.safeParse(args);
    if (!parsed.success) throw new ApiError("Campaign id required");
    const campaign = await prisma.automation.findFirst({ where: { id: parsed.data.id, workspaceId: context.workspaceId }, select: { id: true } });
    if (!campaign) throw new ApiError("Campaign not found", 404);
    const where = { workspaceId: context.workspaceId, automationId: campaign.id };
    const [totalComments, dmSent, dmFailed, publicReplySent, publicReplyFailed, statuses, rawClicks] = await Promise.all([
      prisma.dmLog.count({ where }),
      prisma.dmLog.count({ where: { ...where, dmSentAt: { not: null } } }),
      prisma.dmLog.count({ where: { ...where, status: "FAILED" } }),
      prisma.dmLog.count({ where: { ...where, publicReplySentAt: { not: null } } }),
      prisma.dmLog.count({ where: { ...where, publicReplyError: { not: null } } }),
      prisma.dmLog.groupBy({ by: ["status"], where, _count: { _all: true } }),
      prisma.linkClick.count({ where }),
    ]);
    return { campaignId: campaign.id, totalComments, dmSent, dmFailed, publicReplySent, publicReplyFailed, statuses, rawClicks, note: "Counts are delivery events, not unique recipients. Raw link clicks include previews and repeat requests." };
  }
  if (name === "get_recent_comments") {
    const parsed = z.object({ instagramAccountId: z.string().min(1).max(100).optional(), campaignId: z.string().min(1).max(100).optional(), limit: z.number().int().min(1).max(100).optional().default(25) }).strict().safeParse(args);
    if (!parsed.success) throw new ApiError("Invalid comment query");
    const { instagramAccountId, campaignId, limit } = parsed.data;
    if (instagramAccountId) {
      const account = await getAccount(context, instagramAccountId);
      if (!account) throw new ApiError("Instagram account not found", 404);
    }
    if (campaignId) {
      const campaign = await prisma.automation.findFirst({ where: { id: campaignId, workspaceId: context.workspaceId }, select: { id: true } });
      if (!campaign) throw new ApiError("Campaign not found", 404);
    }
    return prisma.dmLog.findMany({
      where: { workspaceId: context.workspaceId, ...(instagramAccountId ? { instagramAccountId } : {}), ...(campaignId ? { automationId: campaignId } : {}) },
      orderBy: { createdAt: "desc" }, take: limit,
      select: { id: true, commentId: true, commentText: true, commenterId: true, commenterName: true, matchedKeyword: true, status: true, createdAt: true, dmSentAt: true, publicReplySentAt: true, errorMessage: true, publicReplyError: true, automation: { select: { id: true, name: true } }, instagramAccount: { select: { id: true, username: true } } },
    });
  }
  if (name === "list_instagram_conversations") {
    const parsed = accountInput.safeParse(args);
    if (!parsed.success) throw new ApiError("Invalid account selection");
    const account = await getAccount(context, parsed.data.instagramAccountId);
    const contextForAccount = await createInstagramContext(account);
    const raw = await getConversations({ context: contextForAccount, igUserId: account.instagramId });
    return { account: { id: account.id, username: account.username, instagramId: account.instagramId }, conversations: raw.map(c => {
      const contact = c.participants?.data?.find(p => p.id !== account.instagramId) ?? null;
      const last = c.messages?.data?.[0] ?? null;
      return { id: c.id, detailsUnavailable: c.detailsUnavailable ?? false, contact: { id: contact?.id ?? "", username: contact?.username ?? null }, updatedTime: c.updated_time ?? null, lastMessage: last ? { text: last.message ?? "", fromMe: last.from?.id === account.instagramId, createdTime: last.created_time ?? null } : null };
    }) };
  }
  if (name === "get_conversation_messages") {
    const parsed = z.object({ conversationId: z.string().min(1).max(200), instagramAccountId: z.string().min(1).max(100).optional() }).strict().safeParse(args);
    if (!parsed.success) throw new ApiError("Conversation id required");
    const account = await getAccount(context, parsed.data.instagramAccountId);
    const contextForAccount = await createInstagramContext(account);
    const raw = await getConversationMessages({ context: contextForAccount, conversationId: parsed.data.conversationId });
    return { messages: raw.map(m => ({ id: m.id, text: m.message ?? "", fromMe: m.from?.id === account.instagramId, fromUsername: m.from?.username ?? null, createdTime: m.created_time ?? null })).reverse() };
  }
  if (name === "list_instagram_posts") {
    const parsed = accountIdInput.safeParse(args);
    if (!parsed.success) throw new ApiError("Invalid account selection or limit");
    const account = await getAccount(context, parsed.data.instagramAccountId);
    const contextForAccount = await createInstagramContext(account);
    const posts = await getUserMedia({ context: contextForAccount, limit: parsed.data.limit });
    return { account: { id: account.id, username: account.username }, posts: posts.map(p => ({ id: p.id, caption: p.caption ?? "", mediaType: p.media_type, mediaProductType: p.media_product_type ?? null, timestamp: p.timestamp, permalink: p.permalink ?? null, thumbnailUrl: p.thumbnail_url ?? null, likeCount: p.like_count ?? null, commentsCount: p.comments_count ?? null })) };
  }
  if (name === "get_worker_health") {
    if (!z.object({}).strict().safeParse(args).success) throw new ApiError("Invalid arguments");
    const health = await getWorkerHealth();
    return { healthy: health.healthy, ageMs: health.ageMs, heartbeat: health.heartbeat ? { status: health.heartbeat.status, worker: health.heartbeat.worker, checkedAt: health.heartbeat.checkedAt, startedAt: health.heartbeat.startedAt } : null };
  }
  if (name === "get_recent_delivery_errors") {
    const parsed = limitInput.safeParse(args);
    if (!parsed.success) throw new ApiError("Invalid limit");
    const limit = parsed.data.limit;
    const [dmErrors, webhookErrors] = await Promise.all([
      prisma.dmLog.findMany({ where: { workspaceId: context.workspaceId, OR: [{ status: "FAILED" }, { errorMessage: { not: null } }, { publicReplyError: { not: null } }] }, orderBy: { updatedAt: "desc" }, take: limit, select: { id: true, automationId: true, instagramAccountId: true, commentId: true, commentText: true, status: true, errorMessage: true, publicReplyError: true, updatedAt: true, automation: { select: { name: true } }, instagramAccount: { select: { username: true } } } }),
      prisma.webhookEvent.findMany({ where: { workspaceId: context.workspaceId, status: "FAILED" }, orderBy: { createdAt: "desc" }, take: limit, select: { id: true, object: true, errorMessage: true, createdAt: true, processedAt: true } }),
    ]);
    return { dmErrors, webhookErrors };
  }
  throw new ApiError("Unknown tool", 404);
}
