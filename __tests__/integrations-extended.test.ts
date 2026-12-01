import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  automation: { findFirst: vi.fn() },
  dmLog: { count: vi.fn(), groupBy: vi.fn(), findMany: vi.fn() },
  linkClick: { count: vi.fn() },
  webhookEvent: { findMany: vi.fn() },
  account: { id: "ig-account", workspaceId: "ws", instagramId: "ig-user", username: "demo", provider: "META", metaLogin: "INSTAGRAM", zernioAccountId: null, accessToken: "encrypted" },
  getAccount: vi.fn(), createContext: vi.fn(), conversations: vi.fn(), messages: vi.fn(), posts: vi.fn(), recentComments: vi.fn(), health: vi.fn(), alerts: vi.fn(),
}));
vi.mock("@/lib/db/client", () => ({ prisma: { automation: state.automation, dmLog: state.dmLog, linkClick: state.linkClick, webhookEvent: state.webhookEvent } }));
vi.mock("@/lib/instagram-accounts", () => ({ getWorkspaceInstagramAccount: state.getAccount }));
vi.mock("@/lib/instagram/provider", () => ({ createInstagramContext: state.createContext, getConversations: state.conversations, getConversationMessages: state.messages, getUserMedia: state.posts, getRecentMediaComments: state.recentComments }));
vi.mock("@/lib/ops/worker-health", () => ({ getWorkerHealth: state.health }));

import { callTool, listTools } from "@/lib/integrations/mcp";
const base = { workspaceId: "ws", keyId: "key", scopes: ["campaigns:read"] };

beforeEach(() => {
  vi.clearAllMocks();
  state.getAccount.mockResolvedValue(state.account);
  state.createContext.mockResolvedValue({ provider: "META", accessToken: "never-return-this", instagramId: "ig-user", unifiedLogin: false });
  state.conversations.mockResolvedValue([{ id: "thread-1", updated_time: "2026-01-01", participants: { data: [{ id: "contact", username: "person" }, { id: "ig-user" }] }, messages: { data: [{ id: "msg", message: "hello", from: { id: "contact" }, created_time: "2026-01-01" }] } }]);
  state.messages.mockResolvedValue([{ id: "msg", message: "hello", from: { id: "contact", username: "person" }, created_time: "2026-01-01" }]);
  state.posts.mockResolvedValue([{ id: "post-1", caption: "caption", media_type: "IMAGE", timestamp: "2026-01-01", permalink: "https://instagram.com/p/1" }]);
  state.recentComments.mockResolvedValue([{ id: "comment-1", text: "please send info", timestamp: "2026-12-01T07:00:00.000Z", from: { id: "person-1", username: "person" }, replies: { data: [] } }]);
  state.health.mockResolvedValue({ healthy: true, heartbeat: { status: "running", worker: "dm", hostname: "private-host", pid: 12345, checkedAt: "2026-12-01T00:00:00.000Z" }, ageMs: 100 });
  state.alerts.mockResolvedValue([]);
  state.dmLog.count.mockResolvedValue(1);
  state.dmLog.groupBy.mockResolvedValue([{ status: "SENT", _count: { _all: 1 } }]);
  state.linkClick.count.mockResolvedValue(3);
  state.dmLog.findMany.mockResolvedValue([{ id: "log-1", commentText: "link please" }]);
  state.webhookEvent.findMany.mockResolvedValue([{ id: "hook-1", errorMessage: "failed" }]);
});

describe("additional MCP tools", () => {
  it("advertises each tool only with its independent read scope", () => {
    const names = (scopes: string[]) => (listTools({ ...base, scopes }) as Array<{ name: string }>).map(x => x.name);
    expect(names(["campaigns:read"])).toContain("get_campaign_delivery_report");
    expect(names(["campaigns:read"])).not.toContain("get_recent_comments");
    expect(names(["campaigns:read"])).not.toContain("list_instagram_conversations");
    expect(names(["instagram:read"])).toEqual(["get_recent_comments", "list_instagram_conversations", "get_conversation_messages", "list_instagram_posts"]);
    expect(names(["operations:read"])).toEqual(["get_worker_health", "get_recent_delivery_errors"]);
  });

  it("returns campaign delivery counts scoped to the requested workspace and campaign", async () => {
    state.automation.findFirst.mockResolvedValue({ id: "campaign-1" });
    const result = await callTool(base, "get_campaign_delivery_report", { id: "campaign-1" });
    expect(result).toMatchObject({ totalComments: 1, dmSent: 1, dmFailed: 1, publicReplySent: 1, publicReplyFailed: 1, rawClicks: 3 });
    expect(state.automation.findFirst).toHaveBeenCalledWith({ where: { id: "campaign-1", workspaceId: "ws" }, select: { id: true } });
    expect(state.dmLog.count).toHaveBeenCalledWith({ where: { workspaceId: "ws", automationId: "campaign-1" } });
    await expect(callTool({ ...base, scopes: [] }, "get_campaign_delivery_report", { id: "campaign-1" })).rejects.toMatchObject({ status: 403 });
  });

  it("reads Instagram inbox and post data without exposing credentials", async () => {
    const ig = { ...base, scopes: ["instagram:read"] };
    const threads = await callTool(ig, "list_instagram_conversations", {});
    expect(threads).toMatchObject({ conversations: [{ id: "thread-1", contact: { username: "person" }, lastMessage: { text: "hello", fromMe: false } }] });
    const history = await callTool(ig, "get_conversation_messages", { conversationId: "thread-1" });
    expect(history).toMatchObject({ messages: [{ id: "msg", text: "hello", fromMe: false }] });
    const media = await callTool(ig, "list_instagram_posts", { limit: 5 });
    expect(media).toMatchObject({ posts: [{ id: "post-1", caption: "caption" }] });
    expect(JSON.stringify([threads, history, media])).not.toContain("never-return-this");
    const recent = await callTool(ig, "get_recent_comments", { limit: 3, sinceHours: 12, postLimit: 5 });
    expect(recent).toMatchObject({ postsChecked: 1, comments: [{ id: "comment-1", postId: "post-1", text: "please send info", from: { username: "person" } }] });
    expect(state.recentComments).toHaveBeenCalledWith(expect.objectContaining({ mediaId: "post-1", max: 3 }));
    expect(state.getAccount).toHaveBeenCalledWith("ws", undefined);
  });

  it("returns workspace-scoped triggered comments, worker status and delivery errors", async () => {
    const ops = { ...base, scopes: ["operations:read"] };
    expect(await callTool(ops, "get_worker_health", {})).toMatchObject({ healthy: true, heartbeat: { status: "running" } });
    expect(JSON.stringify(await callTool(ops, "get_worker_health", {}))).not.toContain("hostname");
    expect(await callTool(ops, "get_recent_delivery_errors", { limit: 10 })).toMatchObject({ dmErrors: [{ id: "log-1" }], webhookErrors: [{ id: "hook-1" }] });
    await expect(callTool({ ...base, scopes: ["instagram:read"] }, "get_worker_health", {})).rejects.toMatchObject({ status: 403 });
  });
});
