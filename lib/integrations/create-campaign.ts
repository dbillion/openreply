import { z } from "zod";
import { prisma } from "@/lib/db/client";
import { buildInitialCampaignLinks } from "@/lib/campaigns/links";
import { generateReportShareSlug } from "@/lib/reports/share";
import { ApiError } from "./http";
import type { ServiceContext } from "./auth";

export const createCampaignSchema = z.object({
  name: z.string().min(1).max(100),
  goal: z.string().min(1).max(120).optional().nullable(),
  instagramAccountId: z.string().min(1).optional().nullable(),
  postId: z.string().min(1).optional().nullable(),
  postUrl: z.string().url().optional().nullable(),
  pendingNextReel: z.boolean().optional().default(false),
  matchAnyPost: z.boolean().optional().default(false),
  keywords: z.array(z.string().min(1).max(50)).max(10).optional().default([]),
  matchAnyWord: z.boolean().optional().default(false),
  dmTriggerEnabled: z.boolean().optional().default(false),
  dmMessage: z.string().min(1).max(1000),
  openingDmEnabled: z.boolean().optional().default(false),
  openingDmMessage: z.string().max(1000).optional().nullable(),
  openingDmButtonLabel: z.string().max(64).optional().nullable(),
  linkButtonLabel: z.string().max(20).optional().nullable(),
  requireFollow: z.boolean().optional().default(false),
  followPromptMessage: z.string().max(1000).optional().nullable(),
  followPromptButtonLabel: z.string().max(20).optional().nullable(),
  followUpEnabled: z.boolean().optional().default(false),
  followUpMessage: z.string().max(1000).optional().nullable(),
  followUpDelayMinutes: z.number().int().min(0).max(1440).optional().default(0),
  publicReplyEnabled: z.boolean().optional().default(false),
  publicReplyMessage: z.string().max(1000).optional().nullable(),
  publicReplyMessages: z.array(z.string().max(1000)).max(10).optional().default([]),
  trackedDestinationUrl: z.union([z.string().url(), z.literal("")]).optional().nullable(),
  secondaryDestinationUrl: z.union([z.string().url(), z.literal("")]).optional().nullable(),
  secondaryButtonLabel: z.string().max(20).optional().nullable(),
  // New MCP campaigns start paused unless the caller explicitly opts in.
  isActive: z.boolean().optional().default(false),
  wholeWordMatch: z.boolean().optional().default(true),
}).strict()
.refine(d => d.matchAnyPost || d.pendingNextReel || Boolean(d.postId), {
  message: "Choose a specific post, any post, or the next reel",
  path: ["postId"],
})
.refine(d => d.matchAnyWord || d.keywords.length >= 1, {
  message: "Add at least one keyword, or set matchAnyWord to true",
  path: ["keywords"],
})
.refine(d => !d.openingDmEnabled || (Boolean(d.openingDmMessage?.trim()) && Boolean(d.openingDmButtonLabel?.trim())), {
  message: "Opening DM needs both a message and a button label",
  path: ["openingDmMessage"],
});

export async function createCampaign(context: ServiceContext, input: unknown) {
  const parsed = createCampaignSchema.safeParse(input);
  if (!parsed.success) {
    throw new ApiError("Invalid campaign: " + JSON.stringify(parsed.error.flatten().fieldErrors));
  }
  const d = parsed.data;
  const accountId = d.instagramAccountId && d.instagramAccountId !== "all"
    ? d.instagramAccountId : null;
  const account = accountId
    ? await prisma.instagramAccount.findFirst({ where: { id: accountId, workspaceId: context.workspaceId } })
    : await prisma.instagramAccount.findFirst({ where: { workspaceId: context.workspaceId }, orderBy: { connectedAt: "desc" } });
  if (!account) throw new ApiError(accountId
    ? "Instagram account not found in this workspace"
    : "Connect an Instagram account before creating campaigns", 400);

  const links = buildInitialCampaignLinks({
    workspaceId: context.workspaceId,
    primaryUrl: d.trackedDestinationUrl,
    secondaryUrl: d.secondaryDestinationUrl,
    secondaryLabel: d.secondaryButtonLabel,
  });
  const publicReplies = (d.publicReplyMessages.length ? d.publicReplyMessages : d.publicReplyMessage ? [d.publicReplyMessage] : [])
    .map(message => message.trim()).filter(Boolean);
  const specificPost = !d.pendingNextReel && !d.matchAnyPost;

  const created = await prisma.automation.create({
    data: {
      name: d.name,
      goal: d.goal,
      postId: specificPost ? d.postId : null,
      postUrl: specificPost ? d.postUrl : null,
      pendingNextReel: d.pendingNextReel,
      matchAnyPost: d.matchAnyPost,
      keywords: d.matchAnyWord ? [] : d.keywords,
      matchAnyWord: d.matchAnyWord,
      dmTriggerEnabled: d.dmTriggerEnabled,
      dmMessage: d.dmMessage,
      openingDmEnabled: d.openingDmEnabled,
      openingDmMessage: d.openingDmEnabled ? d.openingDmMessage || null : null,
      openingDmButtonLabel: d.openingDmEnabled ? d.openingDmButtonLabel || null : null,
      linkButtonLabel: d.linkButtonLabel || null,
      requireFollow: d.requireFollow,
      followPromptMessage: d.requireFollow ? d.followPromptMessage || null : null,
      followPromptButtonLabel: d.requireFollow ? d.followPromptButtonLabel || null : null,
      followUpEnabled: d.followUpEnabled,
      followUpMessage: d.followUpEnabled ? d.followUpMessage || null : null,
      followUpDelayMinutes: d.followUpEnabled ? d.followUpDelayMinutes : 0,
      publicReplyEnabled: d.publicReplyEnabled,
      publicReplyMessages: d.publicReplyEnabled ? publicReplies : [],
      publicReplyMessage: d.publicReplyEnabled ? publicReplies[0] ?? d.publicReplyMessage ?? null : null,
      isActive: d.isActive,
      wholeWordMatch: d.wholeWordMatch,
      workspaceId: context.workspaceId,
      instagramAccountId: account.id,
      reportShareSlug: generateReportShareSlug(),
      ...(links.length ? { trackedLinks: { create: links } } : {}),
    },
    select: { id: true, name: true, instagramAccountId: true, postId: true, isActive: true, keywords: true, matchAnyWord: true, dmMessage: true, createdAt: true },
  });
  console.info(`[mcp] create_campaign campaign=${created.id} key=${context.keyId}`);
  return created;
}
