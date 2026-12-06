import { getMetaGraphApiVersion, requireEnv } from "@/lib/env";
import { decryptToken } from "@/lib/meta/oauth";

export type SocialPlatform = "FACEBOOK_PAGE" | "THREADS";

export function getFacebookAuthorizationUrl(redirectUri: string, state: string): string {
  const params = new URLSearchParams({
    client_id: requireEnv("META_APP_ID"),
    config_id: requireEnv("META_FACEBOOK_LOGIN_CONFIG_ID"),
    redirect_uri: redirectUri,
    response_type: "code",
    prompt: "login",
    state,
  });
  // Facebook Pages use a dedicated Login for Business configuration. Do not
  // reuse META_LOGIN_CONFIG_ID: that configuration is reserved for Instagram.
  return `https://www.facebook.com/dialog/oauth?${params.toString()}`;
}

function graphHost(platform: SocialPlatform) {
  return platform === "THREADS"
    ? "https://graph.threads.net"
    : `https://graph.facebook.com/${getMetaGraphApiVersion()}`;
}

async function api<T>(url: string, token: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init?.body ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
      ...init?.headers,
    },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.error) {
    const message = data?.error?.message ?? `Meta API request failed (${response.status})`;
    throw new Error(`${message} [${response.status}]`);
  }
  return data as T;
}

export function socialToken(encrypted: string) {
  return decryptToken(encrypted);
}

export async function exchangeFacebookCode(code: string, redirectUri: string) {
  const url = new URL(`${graphHost("FACEBOOK_PAGE")}/oauth/access_token`);
  url.searchParams.set("client_id", requireEnv("META_APP_ID"));
  url.searchParams.set("client_secret", requireEnv("FACEBOOK_APP_SECRET"));
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("code", code);
  return api<{ access_token: string; expires_in?: number }>(url.toString(), "", { headers: {} });
}

export interface FacebookPage {
  id: string;
  name: string;
  access_token: string;
  username?: string;
}

export async function getFacebookPages(userToken: string): Promise<FacebookPage[]> {
  const url = new URL(`${graphHost("FACEBOOK_PAGE")}/me/accounts`);
  url.searchParams.set("fields", "id,name,access_token,username");
  url.searchParams.set("limit", "100");
  const result = await api<{ data?: FacebookPage[] }>(url.toString(), userToken);
  return result.data ?? [];
}

export async function subscribeFacebookPage(pageId: string, pageToken: string) {
  const url = new URL(`${graphHost("FACEBOOK_PAGE")}/${encodeURIComponent(pageId)}/subscribed_apps`);
  url.searchParams.set("subscribed_fields", "feed,messages,messaging_postbacks");
  return api<{ success: boolean }>(url.toString(), pageToken, { method: "POST" });
}

export async function sendFacebookCommentReply(pageToken: string, commentId: string, message: string) {
  const body = new URLSearchParams({ message });
  return api<{ id: string }>(`${graphHost("FACEBOOK_PAGE")}/${encodeURIComponent(commentId)}/comments`, pageToken, { method: "POST", body });
}

export async function sendFacebookPrivateCommentReply(pageId: string, pageToken: string, commentId: string, message: string) {
  const body = new URLSearchParams({
    recipient: JSON.stringify({ comment_id: commentId }),
    message: JSON.stringify({ text: message }),
    messaging_type: "RESPONSE",
  });
  return api<{ recipient_id: string; message_id: string }>(`${graphHost("FACEBOOK_PAGE")}/${encodeURIComponent(pageId)}/messages`, pageToken, { method: "POST", body });
}

export async function sendFacebookMessage(pageId: string, pageToken: string, recipientId: string, message: string) {
  const body = new URLSearchParams({
    recipient: JSON.stringify({ id: recipientId }),
    message: JSON.stringify({ text: message }),
    messaging_type: "RESPONSE",
  });
  return api<{ recipient_id: string; message_id: string }>(`${graphHost("FACEBOOK_PAGE")}/${encodeURIComponent(pageId)}/messages`, pageToken, { method: "POST", body });
}

export async function exchangeThreadsCode(code: string, redirectUri: string) {
  const body = new URLSearchParams({
    client_id: requireEnv("THREADS_APP_ID"),
    client_secret: requireEnv("THREADS_APP_SECRET"),
    code,
    grant_type: "authorization_code",
    redirect_uri: redirectUri,
  });
  return api<{ access_token: string; user_id: string }>("https://graph.threads.net/oauth/access_token", "", { method: "POST", body });
}

export async function getLongLivedThreadsToken(shortToken: string) {
  const url = new URL("https://graph.threads.net/access_token");
  url.searchParams.set("grant_type", "th_exchange_token");
  url.searchParams.set("client_secret", requireEnv("THREADS_APP_SECRET"));
  url.searchParams.set("access_token", shortToken);
  return api<{ access_token: string; expires_in: number }>(url.toString(), shortToken);
}

export async function getThreadsProfile(token: string) {
  const url = new URL("https://graph.threads.net/v1.0/me");
  url.searchParams.set("fields", "id,username,name");
  return api<{ id: string; username: string; name?: string }>(url.toString(), token);
}

export async function sendThreadsReply(token: string, threadUserId: string, replyToId: string, text: string) {
  const create = new URLSearchParams({
    media_type: "TEXT",
    text,
    reply_to_id: replyToId,
  });
  const container = await api<{ id: string }>(`https://graph.threads.net/v1.0/${encodeURIComponent(threadUserId)}/threads`, token, { method: "POST", body: create });
  const publish = new URLSearchParams({ creation_id: container.id });
  return api<{ id: string }>(`https://graph.threads.net/v1.0/${encodeURIComponent(threadUserId)}/threads_publish`, token, { method: "POST", body: publish });
}


export async function refreshThreadsAccessToken(token: string) {
  const url = new URL("https://graph.threads.net/refresh_access_token");
  url.searchParams.set("grant_type", "th_refresh_token");
  url.searchParams.set("access_token", token);
  return api<{ access_token: string; expires_in: number }>(url.toString(), token);
}
