import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db/client";
import { getBaseUrl } from "@/lib/env";
import { encryptToken, verifyOAuthState } from "@/lib/meta/oauth";
import { canManageWorkspace } from "@/lib/workspace-access";
import { exchangeFacebookCode, getFacebookPages, subscribeFacebookPage } from "@/lib/social/meta";
export async function GET(request: NextRequest) {
  const baseUrl = getBaseUrl();
  if (request.nextUrl.searchParams.has("error")) return NextResponse.redirect(`${baseUrl}/settings?social=facebook-denied`);
  const code = request.nextUrl.searchParams.get("code");
  const state = verifyOAuthState(request.nextUrl.searchParams.get("state"));
  if (!code || !state) return NextResponse.redirect(`${baseUrl}/settings?social=facebook-invalid`);
  const session = await auth();
  if (!session?.user?.id) return NextResponse.redirect(`${baseUrl}/login`);
  const membership = await prisma.workspaceMember.findUnique({ where: { workspaceId_userId: { workspaceId: state.workspaceId, userId: session.user.id } } });
  if (!membership || !canManageWorkspace(membership.role)) return NextResponse.redirect(`${baseUrl}/settings?social=forbidden`);
  try {
    const redirectUri = `${baseUrl}/api/social/facebook/callback`;
    const userToken = await exchangeFacebookCode(code, redirectUri);
    const pages = await getFacebookPages(userToken.access_token);
    if (!pages.length) return NextResponse.redirect(`${baseUrl}/settings?social=facebook-no-pages`);
    let connected = 0;
    for (const page of pages) {
      let webhookSubscribed = false;
      try { webhookSubscribed = Boolean((await subscribeFacebookPage(page.id, page.access_token)).success); }
      catch (error) { console.warn("[Social Facebook] Page webhook subscription failed", error instanceof Error ? error.message : "unknown"); }
      const existing = await prisma.socialAccount.findUnique({ where: { platform_platformAccountId: { platform: "FACEBOOK_PAGE", platformAccountId: page.id } }, select: { workspaceId: true } });
      if (existing && existing.workspaceId !== state.workspaceId) continue;
      await prisma.socialAccount.upsert({
        where: { platform_platformAccountId: { platform: "FACEBOOK_PAGE", platformAccountId: page.id } },
        create: { workspaceId: state.workspaceId, platform: "FACEBOOK_PAGE", platformAccountId: page.id, username: page.username ?? page.name, name: page.name, accessToken: encryptToken(page.access_token), tokenExpiresAt: userToken.expires_in ? new Date(Date.now() + userToken.expires_in * 1000) : null, webhookSubscribed, metadata: { pageId: page.id } },
        update: { username: page.username ?? page.name, name: page.name, accessToken: encryptToken(page.access_token), tokenExpiresAt: userToken.expires_in ? new Date(Date.now() + userToken.expires_in * 1000) : null, webhookSubscribed },
      });
      connected++;
    }
    return NextResponse.redirect(`${baseUrl}/settings?social=facebook-connected&count=${connected}`);
  } catch (error) {
    const reason = error instanceof Error ? error.message : "Unknown Facebook OAuth error";
    await prisma.operationalEvent.create({ data: { source: "SYSTEM", level: "ERROR", workspaceId: state.workspaceId, message: "Facebook Page connection failed", payload: { reason } } }).catch(() => {});
    return NextResponse.redirect(`${baseUrl}/settings?social=facebook-failed`);
  }
}
