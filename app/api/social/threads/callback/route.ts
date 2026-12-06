import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db/client";
import { getBaseUrl } from "@/lib/env";
import { encryptToken, verifyOAuthState } from "@/lib/meta/oauth";
import { canManageWorkspace } from "@/lib/workspace-access";
import { exchangeThreadsCode, getLongLivedThreadsToken, getThreadsProfile } from "@/lib/social/meta";
export async function GET(request: NextRequest) {
  const baseUrl = getBaseUrl();
  if (request.nextUrl.searchParams.has("error")) return NextResponse.redirect(`${baseUrl}/settings?social=threads-denied`);
  const code = request.nextUrl.searchParams.get("code");
  const state = verifyOAuthState(request.nextUrl.searchParams.get("state"));
  if (!code || !state) return NextResponse.redirect(`${baseUrl}/settings?social=threads-invalid`);
  const session = await auth();
  if (!session?.user?.id) return NextResponse.redirect(`${baseUrl}/login`);
  const membership = await prisma.workspaceMember.findUnique({ where: { workspaceId_userId: { workspaceId: state.workspaceId, userId: session.user.id } } });
  if (!membership || !canManageWorkspace(membership.role)) return NextResponse.redirect(`${baseUrl}/settings?social=forbidden`);
  try {
    const redirectUri = `${baseUrl}/api/social/threads/callback`;
    const shortToken = await exchangeThreadsCode(code, redirectUri);
    const longToken = await getLongLivedThreadsToken(shortToken.access_token);
    const profile = await getThreadsProfile(longToken.access_token);
    const existing = await prisma.socialAccount.findUnique({ where: { platform_platformAccountId: { platform: "THREADS", platformAccountId: profile.id } }, select: { workspaceId: true } });
    if (existing && existing.workspaceId !== state.workspaceId) return NextResponse.redirect(`${baseUrl}/settings?social=threads-owned-elsewhere`);
    await prisma.socialAccount.upsert({
      where: { platform_platformAccountId: { platform: "THREADS", platformAccountId: profile.id } },
      create: { workspaceId: state.workspaceId, platform: "THREADS", platformAccountId: profile.id, username: profile.username, name: profile.name, accessToken: encryptToken(longToken.access_token), tokenExpiresAt: new Date(Date.now() + longToken.expires_in * 1000), metadata: { username: profile.username } },
      update: { username: profile.username, name: profile.name, accessToken: encryptToken(longToken.access_token), tokenExpiresAt: new Date(Date.now() + longToken.expires_in * 1000) },
    });
    return NextResponse.redirect(`${baseUrl}/settings?social=threads-connected`);
  } catch (error) {
    const reason = error instanceof Error ? error.message : "Unknown Threads OAuth error";
    await prisma.operationalEvent.create({ data: { source: "SYSTEM", level: "ERROR", workspaceId: state.workspaceId, message: "Threads connection failed", payload: { reason } } }).catch(() => {});
    return NextResponse.redirect(`${baseUrl}/settings?social=threads-failed`);
  }
}
