import { NextResponse } from "next/server";
import { getBaseUrl, requireEnv } from "@/lib/env";
import { createOAuthState } from "@/lib/meta/oauth";
import { canManageWorkspace, getCurrentWorkspaceContext } from "@/lib/workspace-access";
export async function GET() {
  const context = await getCurrentWorkspaceContext();
  if (!context) return NextResponse.redirect(`${getBaseUrl()}/login`);
  if (!canManageWorkspace(context.role)) return NextResponse.redirect(`${getBaseUrl()}/settings?social=forbidden`);
  const missing = ["THREADS_APP_ID", "THREADS_APP_SECRET", "ENCRYPTION_KEY", "NEXTAUTH_SECRET"].filter((key) => !process.env[key]);
  if (missing.length) return NextResponse.redirect(`${getBaseUrl()}/settings?social=missing&missing=${encodeURIComponent(missing.join(","))}`);
  const redirectUri = `${getBaseUrl()}/api/social/threads/callback`;
  const url = new URL("https://threads.net/oauth/authorize");
  url.searchParams.set("client_id", requireEnv("THREADS_APP_ID"));
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("scope", "threads_basic,threads_content_publish,threads_read_replies,threads_manage_replies,threads_manage_mentions");
  url.searchParams.set("response_type", "code");
  url.searchParams.set("state", createOAuthState(context.workspaceId));
  return NextResponse.redirect(url);
}
