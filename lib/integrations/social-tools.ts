import { z } from "zod";
import { prisma } from "@/lib/db/client";
import { getBaseUrl } from "@/lib/env";
import { ApiError } from "./http";
import type { ServiceContext } from "./auth";

const emptyInput = z.object({}).strict();
const accountInput = z.object({ socialAccountId: z.string().min(1).max(100).optional() }).strict();
const updateInput = z.object({
  id: z.string().min(1).max(100),
  changes: z.object({
    name: z.string().trim().min(1).max(100).optional(),
    targetPostId: z.string().trim().max(200).nullable().optional(),
    keywords: z.array(z.string().trim().min(1).max(50)).max(10).optional(),
    matchAnyWord: z.boolean().optional(),
    wholeWordMatch: z.boolean().optional(),
    publicReplyEnabled: z.boolean().optional(),
    publicReplyMessage: z.string().max(1000).nullable().optional(),
    privateReplyEnabled: z.boolean().optional(),
    privateReplyMessage: z.string().max(1000).nullable().optional(),
  }).strict().refine(value => Object.keys(value).length > 0, "Provide at least one change"),
}).strict();
const createInput = z.object({
  socialAccountId: z.string().min(1).max(100),
  name: z.string().trim().min(1).max(100),
  targetPostId: z.string().trim().max(200).nullable().optional(),
  keywords: z.array(z.string().trim().min(1).max(50)).max(10).default([]),
  matchAnyWord: z.boolean().default(false),
  wholeWordMatch: z.boolean().default(true),
  publicReplyEnabled: z.boolean().default(true),
  publicReplyMessage: z.string().max(1000).nullable().optional(),
  privateReplyEnabled: z.boolean().default(false),
  privateReplyMessage: z.string().max(1000).nullable().optional(),
}).strict().superRefine((value, ctx) => {
  if (!value.publicReplyEnabled && !value.privateReplyEnabled) ctx.addIssue({ code: "custom", message: "Enable at least one reply action" });
  if (!value.matchAnyWord && value.keywords.length === 0) ctx.addIssue({ code: "custom", message: "Add at least one keyword or enable matchAnyWord" });
  if (value.publicReplyEnabled && !value.publicReplyMessage?.trim()) ctx.addIssue({ code: "custom", message: "A public reply message is required" });
  if (value.privateReplyEnabled && !value.privateReplyMessage?.trim()) ctx.addIssue({ code: "custom", message: "A private reply message is required" });
});

export const socialToolDefinitions = [
  { name: "get_social_integration_status", description: "Read workspace-scoped Facebook/Threads connection and Meta dashboard setup status. Returns callback/webhook URLs, required webhook fields, credential-presence booleans and account subscription indicators; never returns secrets or access tokens.", inputSchema: { type: "object", properties: {}, additionalProperties: false }, scope: "social:read" },
  { name: "list_social_accounts", description: "List Facebook Pages and Threads profiles connected to this workspace. Access tokens are never returned.", inputSchema: { type: "object", properties: {}, additionalProperties: false }, scope: "social:read" },
  { name: "list_social_automations", description: "List Facebook/Threads reply automations in this workspace, optionally filtered to one connected account.", inputSchema: { type: "object", properties: { socialAccountId: { type: "string", minLength: 1, maxLength: 100 } }, additionalProperties: false }, scope: "social:read" },
  { name: "get_social_delivery_report", description: "Read aggregate public/private reply delivery counts and recent interaction outcomes for one social account. Message text and account tokens are omitted.", inputSchema: { type: "object", properties: { socialAccountId: { type: "string", minLength: 1, maxLength: 100 } }, required: ["socialAccountId"], additionalProperties: false }, scope: "social:read" },
  { name: "create_social_automation", description: "Create a Facebook Page or Threads keyword reply automation. Always starts PAUSED; it never sends a reply during creation. Threads supports public replies only; Facebook Pages can also send a private Messenger reply.", inputSchema: { type: "object", properties: { socialAccountId: { type: "string" }, name: { type: "string", minLength: 1, maxLength: 100 }, targetPostId: { type: ["string", "null"], maxLength: 200 }, keywords: { type: "array", items: { type: "string", minLength: 1, maxLength: 50 }, maxItems: 10 }, matchAnyWord: { type: "boolean" }, wholeWordMatch: { type: "boolean" }, publicReplyEnabled: { type: "boolean" }, publicReplyMessage: { type: ["string", "null"], maxLength: 1000 }, privateReplyEnabled: { type: "boolean" }, privateReplyMessage: { type: ["string", "null"], maxLength: 1000 } }, required: ["socialAccountId", "name"], additionalProperties: false }, scope: "social:write" },
  { name: "update_social_automation", description: "Update keywords, targeting and reply text/settings for an existing Facebook/Threads automation. Workspace-scoped; does not send a message. Threads supports public replies only.", inputSchema: { type: "object", properties: { id: { type: "string", minLength: 1, maxLength: 100 }, changes: { type: "object", properties: { name: { type: "string", minLength: 1, maxLength: 100 }, targetPostId: { type: ["string", "null"], maxLength: 200 }, keywords: { type: "array", items: { type: "string", minLength: 1, maxLength: 50 }, maxItems: 10 }, matchAnyWord: { type: "boolean" }, wholeWordMatch: { type: "boolean" }, publicReplyEnabled: { type: "boolean" }, publicReplyMessage: { type: ["string", "null"], maxLength: 1000 }, privateReplyEnabled: { type: "boolean" }, privateReplyMessage: { type: ["string", "null"], maxLength: 1000 } }, additionalProperties: false } }, required: ["id", "changes"], additionalProperties: false }, scope: "social:write" },
  { name: "set_social_automation_active", description: "Activate or pause an existing Facebook/Threads reply automation. Requires the separate social:activate permission because activation can cause future matching inbound comments/replies to receive automated responses; it does not send a test message.", inputSchema: { type: "object", properties: { id: { type: "string", minLength: 1, maxLength: 100 }, isActive: { type: "boolean" } }, required: ["id", "isActive"], additionalProperties: false }, scope: "social:activate" },
] as const;

export async function callSocialTool(context: ServiceContext, name: string, args: unknown) {
  if (name === "get_social_integration_status") {
    if (!emptyInput.safeParse(args).success) throw new ApiError("Invalid arguments");
    const base = getBaseUrl();
    const [accounts, automations] = await Promise.all([
      prisma.socialAccount.findMany({ where: { workspaceId: context.workspaceId }, select: { id: true, platform: true, username: true, name: true, tokenExpiresAt: true, webhookSubscribed: true, connectedAt: true } }),
      prisma.socialAutomation.count({ where: { workspaceId: context.workspaceId } }),
    ]);
    return {
      configured: {
        facebookAppId: Boolean(process.env.META_APP_ID),
        facebookAppSecret: Boolean(process.env.FACEBOOK_APP_SECRET),
        facebookLoginConfig: Boolean(process.env.META_FACEBOOK_LOGIN_CONFIG_ID),
        threadsAppId: Boolean(process.env.THREADS_APP_ID),
        threadsAppSecret: Boolean(process.env.THREADS_APP_SECRET),
        webhookVerifyToken: Boolean(process.env.WEBHOOK_VERIFY_TOKEN),
        encryptionKey: Boolean(process.env.ENCRYPTION_KEY),
      },
      appDomain: new URL(base).hostname,
      requiredPermissions: {
        facebook: ["pages_show_list", "pages_read_engagement", "pages_manage_engagement", "pages_manage_metadata", "pages_messaging"],
        threads: ["threads_basic", "threads_content_publish", "threads_read_replies", "threads_manage_replies", "threads_manage_mentions"],
      },
      endpoints: {
        facebookOAuthCallback: `${base}/api/social/facebook/callback`,
        threadsOAuthCallback: `${base}/api/social/threads/callback`,
        threadsUninstallCallback: `${base}/api/social/threads/uninstall`,
        threadsDeleteCallback: `${base}/api/social/threads/delete`,
        webhookCallback: `${base}/api/social/webhook`,
      },
      dashboardSubscriptions: {
        facebookPageObject: ["feed", "messages"],
        threadsFields: ["replies", "mentions"],
        note: "The Meta app-level webhook subscriptions must be configured in Meta for Developers. Facebook Page installation is also subscribed per Page during OAuth. Threads webhook registration is app-level.",
      },
      accountCount: accounts.length,
      automationCount: automations,
      accounts,
    };
  }
  if (name === "list_social_accounts") {
    if (!emptyInput.safeParse(args).success) throw new ApiError("Invalid arguments");
    const accounts = await prisma.socialAccount.findMany({
      where: { workspaceId: context.workspaceId }, orderBy: { connectedAt: "desc" },
      select: { id: true, platform: true, platformAccountId: true, username: true, name: true, tokenExpiresAt: true, webhookSubscribed: true, connectedAt: true },
    });
    return { accounts };
  }
  if (name === "list_social_automations") {
    const parsed = accountInput.safeParse(args);
    if (!parsed.success) throw new ApiError("Invalid arguments");
    const automations = await prisma.socialAutomation.findMany({
      where: { workspaceId: context.workspaceId, ...(parsed.data.socialAccountId ? { socialAccountId: parsed.data.socialAccountId } : {}) },
      include: { socialAccount: { select: { id: true, platform: true, username: true, name: true } } },
      orderBy: { updatedAt: "desc" },
    });
    return { automations };
  }
  if (name === "get_social_delivery_report") {
    const parsed = z.object({ socialAccountId: z.string().min(1).max(100) }).strict().safeParse(args);
    if (!parsed.success) throw new ApiError("socialAccountId required");
    const account = await prisma.socialAccount.findFirst({ where: { id: parsed.data.socialAccountId, workspaceId: context.workspaceId }, select: { id: true, platform: true, username: true, name: true } });
    if (!account) throw new ApiError("Social account not found", 404);
    const where = { workspaceId: context.workspaceId, socialAccountId: account.id };
    const [total, sent, failed, publicSent, privateSent, recent] = await Promise.all([
      prisma.socialInteractionLog.count({ where }),
      prisma.socialInteractionLog.count({ where: { ...where, status: "SENT" } }),
      prisma.socialInteractionLog.count({ where: { ...where, status: { in: ["FAILED", "PARTIAL_OR_FAILED"] } } }),
      prisma.socialInteractionLog.count({ where: { ...where, publicReplySentAt: { not: null } } }),
      prisma.socialInteractionLog.count({ where: { ...where, privateReplySentAt: { not: null } } }),
      prisma.socialInteractionLog.findMany({ where, orderBy: { updatedAt: "desc" }, take: 20, select: { id: true, automationId: true, interactionType: true, matchedKeyword: true, status: true, publicReplySentAt: true, privateReplySentAt: true, errorMessage: true, updatedAt: true } }),
    ]);
    return { account, total, sent, failed, publicSent, privateSent, recent };
  }
  if (name === "create_social_automation") {
    const parsed = createInput.safeParse(args);
    if (!parsed.success) throw new ApiError("Invalid automation: " + parsed.error.issues.map(i => i.message).join("; "));
    const account = await prisma.socialAccount.findFirst({ where: { id: parsed.data.socialAccountId, workspaceId: context.workspaceId }, select: { id: true, platform: true, username: true } });
    if (!account) throw new ApiError("Social account not found in this workspace", 404);
    if (account.platform === "THREADS" && parsed.data.privateReplyEnabled) throw new ApiError("Threads supports public replies only");
    const automation = await prisma.socialAutomation.create({
      data: { ...parsed.data, workspaceId: context.workspaceId, isActive: false },
      select: { id: true, name: true, socialAccountId: true, targetPostId: true, keywords: true, matchAnyWord: true, publicReplyEnabled: true, publicReplyMessage: true, privateReplyEnabled: true, isActive: true, createdAt: true },
    });
    console.info(`[mcp] create_social_automation id=${automation.id} key=${context.keyId}`);
    return { ...automation, account, note: "Created paused. No message was sent." };
  }
  if (name === "update_social_automation") {
    const parsed = updateInput.safeParse(args);
    if (!parsed.success) throw new ApiError("Invalid automation update: " + parsed.error.issues.map(i => i.message).join("; "));
    const current = await prisma.socialAutomation.findFirst({
      where: { id: parsed.data.id, workspaceId: context.workspaceId },
      include: { socialAccount: { select: { platform: true } } },
    });
    if (!current) throw new ApiError("Social automation not found", 404);
    const next = { ...current, ...parsed.data.changes };
    if (!next.publicReplyEnabled && !next.privateReplyEnabled) throw new ApiError("At least one reply action must remain enabled");
    if (!next.matchAnyWord && next.keywords.length === 0) throw new ApiError("Add at least one keyword or enable matchAnyWord");
    if (next.publicReplyEnabled && !next.publicReplyMessage?.trim()) throw new ApiError("A public reply message is required");
    if (next.privateReplyEnabled && !next.privateReplyMessage?.trim()) throw new ApiError("A private reply message is required");
    if (current.socialAccount.platform === "THREADS" && next.privateReplyEnabled) throw new ApiError("Threads supports public replies only");
    const updated = await prisma.socialAutomation.updateMany({ where: { id: current.id, workspaceId: context.workspaceId }, data: parsed.data.changes });
    if (!updated.count) throw new ApiError("Social automation not found", 404);
    const result = await prisma.socialAutomation.findFirst({
      where: { id: current.id, workspaceId: context.workspaceId },
      select: { id: true, name: true, keywords: true, matchAnyWord: true, publicReplyEnabled: true, publicReplyMessage: true, privateReplyEnabled: true, isActive: true, socialAccount: { select: { platform: true, username: true } } },
    });
    console.info(`[mcp] update_social_automation id=${current.id} key=${context.keyId}`);
    return result;
  }
  if (name === "set_social_automation_active") {
    const parsed = z.object({ id: z.string().min(1).max(100), isActive: z.boolean() }).strict().safeParse(args);
    if (!parsed.success) throw new ApiError("Automation id and isActive required");
    const result = await prisma.socialAutomation.updateMany({ where: { id: parsed.data.id, workspaceId: context.workspaceId }, data: { isActive: parsed.data.isActive } });
    if (!result.count) throw new ApiError("Social automation not found", 404);
    const automation = await prisma.socialAutomation.findFirst({ where: { id: parsed.data.id, workspaceId: context.workspaceId }, select: { id: true, name: true, isActive: true, socialAccount: { select: { platform: true, username: true } } } });
    console.info(`[mcp] set_social_automation_active id=${parsed.data.id} active=${parsed.data.isActive} key=${context.keyId}`);
    return automation;
  }
  throw new ApiError("Unknown social tool", 404);
}
