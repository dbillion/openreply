import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  accounts: { findMany: vi.fn(), findFirst: vi.fn() },
  automations: { findMany: vi.fn(), create: vi.fn(), updateMany: vi.fn(), findFirst: vi.fn(), count: vi.fn() },
  logs: { count: vi.fn(), findMany: vi.fn() },
}));
vi.mock("@/lib/db/client", () => ({ prisma: { socialAccount: state.accounts, socialAutomation: state.automations, socialInteractionLog: state.logs } }));
vi.mock("@/lib/env", () => ({ getBaseUrl: () => "https://openreply.example" }));

import { callTool, listTools } from "@/lib/integrations/mcp";
const base = { workspaceId: "workspace-1", keyId: "key-1", scopes: ["social:read"] };

beforeEach(() => {
  vi.clearAllMocks();
  state.accounts.findMany.mockResolvedValue([{ id: "acct-1", platform: "THREADS", username: "threader", tokenExpiresAt: null, webhookSubscribed: false }]);
  state.accounts.findFirst.mockResolvedValue({ id: "acct-1", platform: "THREADS", username: "threader" });
  state.automations.findMany.mockResolvedValue([]);
  state.automations.create.mockResolvedValue({ id: "auto-1", name: "FAQ", socialAccountId: "acct-1", isActive: false });
  state.automations.updateMany.mockResolvedValue({ count: 1 });
  state.automations.findFirst.mockResolvedValue({ id: "auto-1", name: "FAQ", isActive: true, socialAccount: { platform: "THREADS", username: "threader" } });
  state.logs.count.mockResolvedValue(1);
  state.logs.findMany.mockResolvedValue([{ id: "log-1", status: "SENT", errorMessage: null }]);
});

describe("Facebook and Threads MCP tools", () => {
  it("advertises read and write tools only for their own scopes", () => {
    const names = (scopes: string[]) => (listTools({ ...base, scopes }) as Array<{ name: string }>).map(x => x.name);
    expect(names(["social:read"])).toEqual(["get_social_integration_status", "list_social_accounts", "list_social_automations", "get_social_delivery_report"]);
    expect(names(["social:write"])).toEqual(["create_social_automation", "update_social_automation"]);
    expect(names(["social:activate"])).toEqual(["set_social_automation_active"]);
    expect(names(["campaigns:read"])).not.toContain("list_social_accounts");
  });

  it("returns workspace-scoped account and dashboard setup information without credentials", async () => {
    const result = await callTool(base, "get_social_integration_status", {}) as {
      appDomain: string;
      endpoints: { facebookOAuthCallback: string; threadsOAuthCallback: string; webhookCallback: string };
      requiredPermissions: { facebook: string[]; threads: string[] };
      dashboardSubscriptions: { facebookPageObject: string[]; threadsFields: string[] };
    };
    expect(result.appDomain).toBe("openreply.example");
    expect(result.requiredPermissions.facebook).toContain("pages_manage_metadata");
    expect(result.requiredPermissions.threads).toContain("threads_manage_mentions");
    expect(result.endpoints).toMatchObject({
      facebookOAuthCallback: "https://openreply.example/api/social/facebook/callback",
      threadsOAuthCallback: "https://openreply.example/api/social/threads/callback",
      webhookCallback: "https://openreply.example/api/social/webhook",
    });
    expect(result.dashboardSubscriptions).toMatchObject({ facebookPageObject: ["feed", "messages"], threadsFields: ["replies", "mentions"] });
    expect(JSON.stringify(result)).not.toMatch(/accessToken|orp_/i);
    expect(state.accounts.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { workspaceId: "workspace-1" } }));
  });

  it("creates paused automations and blocks private replies on Threads", async () => {
    const writer = { ...base, scopes: ["social:write"] };
    const result = await callTool(writer, "create_social_automation", {
      socialAccountId: "acct-1", name: "FAQ", keywords: ["info"], publicReplyMessage: "Thanks!",
    }) as { note: string };
    expect(state.automations.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ workspaceId: "workspace-1", socialAccountId: "acct-1", isActive: false }),
    }));
    expect(result.note).toMatch(/paused/i);
    await expect(callTool(writer, "create_social_automation", {
      socialAccountId: "acct-1", name: "FAQ", keywords: ["info"], publicReplyMessage: "Thanks!",
      privateReplyEnabled: true, privateReplyMessage: "DM",
    })).rejects.toMatchObject({ status: 400 });
    await expect(callTool(base, "create_social_automation", {
      socialAccountId: "acct-1", name: "FAQ", keywords: ["info"], publicReplyMessage: "Thanks!",
    })).rejects.toMatchObject({ status: 403 });
  });

  it("updates a workspace-owned automation while enforcing platform capabilities", async () => {
    const writer = { ...base, scopes: ["social:write"] };
    state.automations.findFirst.mockResolvedValueOnce({ id: "auto-1", workspaceId: "workspace-1", publicReplyEnabled: true, publicReplyMessage: "Thanks", privateReplyEnabled: false, privateReplyMessage: null, matchAnyWord: false, keywords: ["info"], socialAccount: { platform: "THREADS" } });
    const result = await callTool(writer, "update_social_automation", { id: "auto-1", changes: { publicReplyMessage: "Updated" } });
    expect(state.automations.updateMany).toHaveBeenCalledWith({ where: { id: "auto-1", workspaceId: "workspace-1" }, data: { publicReplyMessage: "Updated" } });
    expect(result).toMatchObject({ id: "auto-1" });
    state.automations.findFirst.mockResolvedValueOnce({ id: "auto-1", workspaceId: "workspace-1", publicReplyEnabled: true, publicReplyMessage: "Thanks", privateReplyEnabled: false, privateReplyMessage: null, matchAnyWord: false, keywords: ["info"], socialAccount: { platform: "THREADS" } });
    await expect(callTool(writer, "update_social_automation", { id: "auto-1", changes: { privateReplyEnabled: true, privateReplyMessage: "DM" } })).rejects.toMatchObject({ status: 400 });
  });

  it("activates only automations belonging to the caller workspace", async () => {
    const writer = { ...base, scopes: ["social:activate"] };
    const result = await callTool(writer, "set_social_automation_active", { id: "auto-1", isActive: true });
    expect(state.automations.updateMany).toHaveBeenCalledWith({ where: { id: "auto-1", workspaceId: "workspace-1" }, data: { isActive: true } });
    expect(result).toMatchObject({ id: "auto-1", isActive: true });
  });

  it("returns sanitized delivery statistics for a workspace-owned account", async () => {
    const result = await callTool(base, "get_social_delivery_report", { socialAccountId: "acct-1" }) as {
      account: { id: string }; total: number; sent: number; failed: number; publicSent: number; privateSent: number;
    };
    expect(result).toMatchObject({ account: { id: "acct-1" }, total: 1, sent: 1, failed: 1, publicSent: 1, privateSent: 1 });
    expect(JSON.stringify(result)).not.toContain("accessToken");
  });
});
