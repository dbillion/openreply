import { NextResponse } from "next/server";
import { getCurrentWorkspaceContext } from "@/lib/workspace-access";
import { prisma } from "@/lib/db/client";
import { getBaseUrl } from "@/lib/env";
export async function GET() {
  const context = await getCurrentWorkspaceContext();
  if (!context) return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  const accounts = await prisma.socialAccount.findMany({
    where: { workspaceId: context.workspaceId },
    orderBy: { connectedAt: "desc" },
    select: { id: true, platform: true, platformAccountId: true, username: true, name: true, tokenExpiresAt: true, webhookSubscribed: true, connectedAt: true },
  });
  const base = getBaseUrl();
  return NextResponse.json({
    success: true,
    data: accounts,
    setup: {
      configured: {
        facebook: Boolean(process.env.META_APP_ID && process.env.FACEBOOK_APP_SECRET),
        facebookLoginConfig: Boolean(process.env.META_FACEBOOK_LOGIN_CONFIG_ID),
        threads: Boolean(process.env.THREADS_APP_ID && process.env.THREADS_APP_SECRET),
        webhookVerifyToken: Boolean(process.env.WEBHOOK_VERIFY_TOKEN),
      },
      appDomain: new URL(base).hostname,
      endpoints: {
        facebookOAuthCallback: `${base}/api/social/facebook/callback`,
        threadsOAuthCallback: `${base}/api/social/threads/callback`,
        threadsUninstallCallback: `${base}/api/social/threads/uninstall`,
        threadsDeleteCallback: `${base}/api/social/threads/delete`,
        webhookCallback: `${base}/api/social/webhook`,
      },
      subscriptions: {
        facebookPageObject: ["feed", "messages"],
        threadsFields: ["replies", "mentions"],
      },
    },
  }, { headers: { "Cache-Control": "no-store" } });
}
