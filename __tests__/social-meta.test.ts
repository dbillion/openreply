import { afterEach, describe, expect, it, vi } from "vitest";
import { getFacebookAuthorizationUrl, sendFacebookCommentReply, sendFacebookPrivateCommentReply, sendFacebookMessage, sendThreadsReply } from "@/lib/social/meta";

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

function jsonResponse(body: unknown) {
  return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
}

describe("Facebook and Threads send adapters", () => {
  it("posts a public Facebook Page comment reply", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse({ id: "reply-1" }));
    const result = await sendFacebookCommentReply("page-token", "comment-1", "Thanks!");
    expect(result.id).toBe("reply-1");
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toContain("/comment-1/comments");
    expect(new URLSearchParams(String(init?.body)).get("message")).toBe("Thanks!");
  });

  it("sends a Facebook private comment reply using comment_id recipient", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse({ message_id: "m-1", recipient_id: "person-1" }));
    await sendFacebookPrivateCommentReply("page-1", "page-token", "comment-1", "I'll message you");
    const [, init] = fetchMock.mock.calls[0];
    const body = new URLSearchParams(String(init?.body));
    expect(JSON.parse(body.get("recipient") ?? "{}")).toEqual({ comment_id: "comment-1" });
    expect(JSON.parse(body.get("message") ?? "{}")).toEqual({ text: "I'll message you" });
  });

  it("sends Messenger responses to the Page-scoped recipient", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse({ message_id: "m-2", recipient_id: "psid-1" }));
    await sendFacebookMessage("page-1", "page-token", "psid-1", "Hello");
    const [, init] = fetchMock.mock.calls[0];
    const body = new URLSearchParams(String(init?.body));
    expect(JSON.parse(body.get("recipient") ?? "{}")).toEqual({ id: "psid-1" });
    expect(body.get("messaging_type")).toBe("RESPONSE");
  });

  it("creates then publishes a Threads reply to the triggering reply", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse({ id: "container-1" }))
      .mockResolvedValueOnce(jsonResponse({ id: "published-reply-1" }));
    const result = await sendThreadsReply("threads-token", "threads-user-1", "reply-to-1", "Thanks!");
    expect(result.id).toBe("published-reply-1");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [createUrl, createInit] = fetchMock.mock.calls[0];
    expect(String(createUrl)).toContain("/threads-user-1/threads");
    const createBody = new URLSearchParams(String(createInit?.body));
    expect(createBody.get("reply_to_id")).toBe("reply-to-1");
    expect(createBody.get("media_type")).toBe("TEXT");
    const [publishUrl, publishInit] = fetchMock.mock.calls[1];
    expect(String(publishUrl)).toContain("/threads-user-1/threads_publish");
    expect(new URLSearchParams(String(publishInit?.body)).get("creation_id")).toBe("container-1");
  });
});

describe("Facebook OAuth URL", () => {
  it("uses the configured Unified Login and does not send legacy scope names", () => {
    vi.stubEnv("META_APP_ID", "facebook-app-id");
    vi.stubEnv("META_LOGIN_CONFIG_ID", "instagram-only-config");
    vi.stubEnv("META_FACEBOOK_LOGIN_CONFIG_ID", "facebook-pages-config");
    const url = new URL(getFacebookAuthorizationUrl("https://openreply.example/api/social/facebook/callback", "signed-state"));
    expect(url.origin + url.pathname).toBe("https://www.facebook.com/dialog/oauth");
    expect(url.searchParams.get("client_id")).toBe("facebook-app-id");
    expect(url.searchParams.get("config_id")).toBe("facebook-pages-config");
    expect(url.searchParams.get("redirect_uri")).toBe("https://openreply.example/api/social/facebook/callback");
    expect(url.searchParams.get("prompt")).toBe("login");
    expect(url.searchParams.has("scope")).toBe(false);
  });

  it("does not fall back to the Instagram configuration when the Facebook configuration is missing", () => {
    vi.stubEnv("META_APP_ID", "facebook-app-id");
    vi.stubEnv("META_LOGIN_CONFIG_ID", "instagram-only-config");
    vi.stubEnv("META_FACEBOOK_LOGIN_CONFIG_ID", "");
    expect(() => getFacebookAuthorizationUrl("https://openreply.example/api/social/facebook/callback", "signed-state")).toThrow(/META_FACEBOOK_LOGIN_CONFIG_ID/);
  });
});
