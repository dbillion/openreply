import { z } from "zod";
import { applyCampaignUpdate, CampaignUpdateError, updateAutomationSchema } from "@/lib/campaigns/update";
import { getCampaign, getCampaignStats, listCampaigns } from "./campaigns";
import { requireScope, type ServiceContext } from "./auth";
import { ApiError } from "./http";
import { createCampaign } from "./create-campaign";
import { duplicateCampaign } from "@/lib/campaigns/duplicate";
import { callExtendedTool, extendedToolDefinitions } from "./extended-tools";
import { callSocialTool, socialToolDefinitions } from "./social-tools";

const idSchema = { type: "object", properties: { id: { type: "string", minLength: 1, maxLength: 100 } }, required: ["id"], additionalProperties: false };
const changesSchema = updateAutomationSchema.omit({ instagramAccountId: true, reportShareEnabled: true }).strict();
const writeTools = [
  { name: "duplicate_campaign", description: "Duplicate a campaign in this workspace, including its settings and tracked links. The copy receives fresh tracking links and starts inactive.", inputSchema: idSchema },
  { name: "create_campaign", description: "Create a campaign in this workspace. Requires a specific postId, matchAnyPost, or pendingNextReel, plus keywords or matchAnyWord. Campaigns are created inactive by default; set isActive=true only when ready to start automated replies.", inputSchema: { type: "object", properties: { name: { type: "string", minLength: 1, maxLength: 100 }, goal: { type: ["string", "null"], maxLength: 120 }, instagramAccountId: { type: "string" }, postId: { type: "string" }, postUrl: { type: "string", format: "uri" }, pendingNextReel: { type: "boolean" }, matchAnyPost: { type: "boolean" }, keywords: { type: "array", items: { type: "string", minLength: 1, maxLength: 50 }, maxItems: 10 }, matchAnyWord: { type: "boolean" }, dmTriggerEnabled: { type: "boolean" }, dmMessage: { type: "string", minLength: 1, maxLength: 1000 }, openingDmEnabled: { type: "boolean" }, openingDmMessage: { type: "string", maxLength: 1000 }, openingDmButtonLabel: { type: "string", maxLength: 64 }, linkButtonLabel: { type: "string", maxLength: 20 }, requireFollow: { type: "boolean" }, followPromptMessage: { type: "string", maxLength: 1000 }, followPromptButtonLabel: { type: "string", maxLength: 20 }, followUpEnabled: { type: "boolean" }, followUpMessage: { type: "string", maxLength: 1000 }, followUpDelayMinutes: { type: "integer", minimum: 0, maximum: 1440 }, publicReplyEnabled: { type: "boolean" }, publicReplyMessage: { type: "string", maxLength: 1000 }, publicReplyMessages: { type: "array", items: { type: "string", maxLength: 1000 }, maxItems: 10 }, trackedDestinationUrl: { type: "string" }, secondaryDestinationUrl: { type: "string" }, secondaryButtonLabel: { type: "string", maxLength: 20 }, isActive: { type: "boolean", description: "Defaults to false for safety." }, wholeWordMatch: { type: "boolean" } }, required: ["name", "dmMessage"], additionalProperties: false } },
  { name: "update_campaign", description: "Edit a campaign: keywords, DM/opening/follow/public-reply messages, tracked links, button labels, post targeting, isActive. Only the fields passed in `changes` are modified.",
    inputSchema: { type: "object", properties: { id: { type: "string", minLength: 1, maxLength: 100 }, changes: { type: "object", description: "Subset of campaign fields, e.g. {\"dmMessage\":\"...\",\"keywords\":[\"guide\"],\"trackedDestinationUrl\":\"https://...\"}" } }, required: ["id", "changes"], additionalProperties: false } },
  { name: "set_campaign_active", description: "Switch a campaign on (true) or off (false). Off stops all automatic replies for it.",
    inputSchema: { type: "object", properties: { id: { type: "string", minLength: 1, maxLength: 100 }, isActive: { type: "boolean" } }, required: ["id", "isActive"], additionalProperties: false } },
];
const tools = [
  { name: "list_campaigns", description: "List up to 100 campaigns in this workspace; use get_campaign for complete settings and destination links.", inputSchema: { type: "object", properties: {}, additionalProperties: false } },
  { name: "get_campaign", description: "Read campaign settings and ordered destination links. Missing links are null, not invented.", inputSchema: idSchema },
  { name: "get_campaign_stats", description: "Read aggregate send outcomes and raw link requests, not recipient conversions.", inputSchema: idSchema },
];

export function listTools(context: ServiceContext) {
  const out: unknown[] = [];
  if (context.scopes.includes("campaigns:read")) out.push(...tools.map(tool => ({ ...tool, annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } })));
  if (context.scopes.includes("campaigns:write")) out.push(...writeTools.map(tool => ({ ...tool, annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: !["create_campaign", "duplicate_campaign"].includes(tool.name), openWorldHint: false } })));
  for (const tool of socialToolDefinitions) {
    if (context.scopes.includes(tool.scope)) out.push({ name: tool.name, description: tool.description, inputSchema: tool.inputSchema, annotations: { readOnlyHint: tool.scope === "social:read", destructiveHint: tool.name === "set_social_automation_active", idempotentHint: tool.scope === "social:read" || tool.name === "set_social_automation_active", openWorldHint: false } });
  }
  for (const tool of extendedToolDefinitions) {
    if (context.scopes.includes(tool.scope)) out.push({ name: tool.name, description: tool.description, inputSchema: tool.inputSchema, annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: tool.scope === "instagram:read" } });
  }
  return out;
}

export async function callTool(context: ServiceContext, name: string, args: unknown) {
  const social = socialToolDefinitions.find(tool => tool.name === name);
  if (social) {
    requireScope(context, social.scope);
    return callSocialTool(context, name, args);
  }
  const extended = extendedToolDefinitions.find(tool => tool.name === name);
  if (extended) {
    requireScope(context, extended.scope);
    return callExtendedTool(context, name, args);
  }
  if (writeTools.some(tool => tool.name === name)) {
    requireScope(context, "campaigns:write");
    if (name === "create_campaign") return createCampaign(context, args);
    if (name === "duplicate_campaign") {
      const input = z.object({ id: z.string().min(1).max(100) }).strict().safeParse(args);
      if (!input.success) throw new ApiError("Campaign id required");
      const duplicate = await duplicateCampaign({ automationId: input.data.id, workspaceId: context.workspaceId });
      if (!duplicate) throw new ApiError("Campaign not found", 404);
      console.info(`[mcp] duplicate_campaign source=${input.data.id} copy=${duplicate.id} key=${context.keyId}`);
      return { id: duplicate.id, name: duplicate.name, instagramAccountId: duplicate.instagramAccountId, postId: duplicate.postId, isActive: duplicate.isActive, keywords: duplicate.keywords, trackedLinkCount: duplicate.trackedLinks.length };
    }
    const parsedArgs = name === "update_campaign"
      ? z.object({ id: z.string().min(1).max(100), changes: changesSchema }).strict().safeParse(args)
      : z.object({ id: z.string().min(1).max(100), isActive: z.boolean() }).strict().safeParse(args);
    if (!parsedArgs.success) throw new ApiError("Invalid tool arguments: " + JSON.stringify(parsedArgs.error.flatten().fieldErrors));
    const a = parsedArgs.data as { id: string; changes?: Record<string, unknown>; isActive?: boolean };
    try {
      const updated = await applyCampaignUpdate(context.workspaceId, a.id, (name === "update_campaign" ? a.changes : { isActive: a.isActive }) as never);
      console.info(`[mcp] ${name} campaign=${a.id} key=${context.keyId}`);
      return getCampaign({ ...context, scopes: ["campaigns:read"] }, updated.id);
    } catch (error) {
      if (error instanceof CampaignUpdateError) throw new ApiError(error.message, error.status);
      throw error;
    }
  }
  requireScope(context, "campaigns:read");
  if (name === "list_campaigns") {
    if (!z.object({}).strict().safeParse(args).success) throw new ApiError("Invalid tool arguments");
    return listCampaigns(context);
  }
  if (!tools.some(tool => tool.name === name)) throw new ApiError("Unknown tool", 404);
  const input = z.object({ id: z.string().min(1).max(100) }).strict().safeParse(args);
  if (!input.success) throw new ApiError("Campaign id required");
  return name === "get_campaign" ? getCampaign(context, input.data.id) : getCampaignStats(context, input.data.id);
}
