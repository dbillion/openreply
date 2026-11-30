import { z } from "zod";
import { applyCampaignUpdate, CampaignUpdateError, updateAutomationSchema } from "@/lib/campaigns/update";
import { getCampaign, getCampaignStats, listCampaigns } from "./campaigns";
import { requireScope, type ServiceContext } from "./auth";
import { ApiError } from "./http";

const idSchema = { type: "object", properties: { id: { type: "string", minLength: 1, maxLength: 100 } }, required: ["id"], additionalProperties: false };
const changesSchema = updateAutomationSchema.omit({ instagramAccountId: true, reportShareEnabled: true }).strict();
const writeTools = [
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
  if (context.scopes.includes("campaigns:write")) out.push(...writeTools.map(tool => ({ ...tool, annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false } })));
  return out;
}

export async function callTool(context: ServiceContext, name: string, args: unknown) {
  if (writeTools.some(tool => tool.name === name)) {
    requireScope(context, "campaigns:write");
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
