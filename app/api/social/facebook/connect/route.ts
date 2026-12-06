import { NextResponse } from "next/server";
import { getBaseUrl } from "@/lib/env";
import { createOAuthState } from "@/lib/meta/oauth";
import { canManageWorkspace, getCurrentWorkspaceContext } from "@/lib/workspace-access";
import { getFacebookAuthorizationUrl } from "@/lib/social/meta";
export async function GET() {
  const context = await getCurrentWorkspaceContext();
  if (!context) return NextResponse.redirect(`${getBaseUrl()}/login`);
  if (!canManageWorkspace(context.role)) return NextResponse.redirect(`${getBaseUrl()}/settings?social=forbidden`);
  const required = ["META_APP_ID", "FACEBOOK_APP_SECRET", "META_FACEBOOK_LOGIN_CONFIG_ID", "ENCRYPTION_KEY", "NEXTAUTH_SECRET"];
  const missing = required.filter((key) => !process.env[key]);
  if (missing.length) return NextResponse.redirect(`${getBaseUrl()}/settings?social=missing&missing=${encodeURIComponent(missing.join(","))}`);
  const redirectUri = `${getBaseUrl()}/api/social/facebook/callback`;
  const url = getFacebookAuthorizationUrl(redirectUri, createOAuthState(context.workspaceId));
  return NextResponse.redirect(url);
}
