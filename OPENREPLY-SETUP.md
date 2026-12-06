# OpenReply on this machine (free, self-hosted)

Folder: `openreply` | Runs on Kiri / Docker | Web: http://127.0.0.1:3100 (local only until you expose it)
Public URL (optional, after step 2): https://your-host.tailnet.ts.net:10000

What runs: postgres, redis, web, worker, cron. All restart automatically (`unless-stopped`).
The worker sends the DMs. The cron container refreshes Instagram tokens. Both must stay up.

Check anytime:
    curl -s http://127.0.0.1:3100/api/health        # worker.healthy must be true
    docker compose -f docker-compose.kiri.yml ps
    docker compose -f docker-compose.kiri.yml logs --tail 50 worker

## 1. Login email (free): magic links are the only way to sign in

Option A (easiest, free): Gmail app password
1. Google Account, Security, turn on 2-Step Verification, then App passwords, create one named OpenReply.
2. In ~/openreply/.env set (remove spaces from the password, write @ in the address as %40):
       EMAIL_SERVER=smtps://youraddress%40gmail.com:APPPASSWORD@smtp.gmail.com:465
       EMAIL_FROM=OpenReply <youraddress@gmail.com>
       ALLOWED_EMAILS=youraddress@gmail.com
Option B: Resend free plan. It needs a domain you own with DNS verified, so only use it if you have one.
Set RESEND_API_KEY and an EMAIL_FROM on that domain.

ALLOWED_EMAILS is not optional for you: without it anyone who reaches the public URL can create a workspace.

## 2. Expose it (only after ALLOWED_EMAILS is set)

    tailscale funnel --bg --https=10000 http://127.0.0.1:3100

Port 443 already points at localhost:8444 and 8443 is Postiz, so OpenReply uses 10000.
Then recreate so settings load:
    cd ~/openreply && docker compose -f docker-compose.kiri.yml up -d

## 3. Meta app (the slow part, about 45 minutes)

Based on the project's docs/setup.md. Apps created from October 2026 may only offer "API setup with
Unified login". Both paths are covered by the app; follow what your dashboard shows.

1. developers.facebook.com/apps, Create app, type Business, use case "Manage messaging and content on Instagram".
   Do not pick the Marketing API or "Authenticate with Facebook Login" use cases.
2. Instagram account must be Business or Creator (Instagram, Settings, Account type).
3. Add yourself as an Instagram tester: App roles, Roles, Instagram testers, add your username.
   THEN accept it inside Instagram: Settings and activity, Apps and websites, Tester invites.
   Skipping the accept step gives "Insufficient Developer Role".

If your app shows "API setup with Instagram login":
4a. Copy Instagram app ID and secret from that page into .env: INSTAGRAM_APP_ID, INSTAGRAM_APP_SECRET.
4b. App settings, Basic, App secret into FACEBOOK_APP_SECRET.
4c. Business login settings, OAuth redirect URI (no trailing slash):
        https://your-host.tailnet.ts.net:10000/api/instagram/callback

If your app shows only "Unified login":
4d. Create a login configuration with instagram_basic, instagram_manage_messages, instagram_manage_comments
    (add instagram_manage_insights for analytics).
4e. Add the Facebook Login for Business product, edit that same configuration, add business_management.
    Without it you get "No Instagram account is assigned to this login".
4f. .env: META_APP_ID (App settings, Basic, App ID), FACEBOOK_APP_SECRET, META_LOGIN_CONFIG_ID.

Webhook (both paths):
5. Callback URL: https://your-host.tailnet.ts.net:10000/api/webhook
   Verify token: the WEBHOOK_VERIFY_TOKEN line already in ~/openreply/.env (read it with: grep WEBHOOK_VERIFY_TOKEN .env)
   Subscribe to BOTH fields: comments and messages.
   If Meta refuses the URL, the likely cause is the :10000 port. Meta's webhook port rules are not something
   I verified. Fallback: point Funnel port 443 at OpenReply instead (it currently forwards to a service on
   localhost:8444 that returns 502), or tell me and I will move things around.
6. Publish: Publish menu. Privacy, terms and data deletion URLs are served by the app:
        https://your-host.tailnet.ts.net:10000/privacy
        https://your-host.tailnet.ts.net:10000/terms
        https://your-host.tailnet.ts.net:10000/data-deletion
   Real comment webhooks only arrive when the app is Live. In Development only the console Test button delivers.
7. Standard Access covers only accounts with a role on your app. Your own account is fine. Other people's
   accounts need Meta App Review, which you can skip if this is only for you.

After editing .env run:  docker compose -f docker-compose.kiri.yml up -d

## 4. Test and use

1. Open the public URL, enter your email, click the magic link.
2. Settings, Connect Instagram.
3. New campaign on a post, keyword TEST. Optional: turn on the follow gate and the public reply.
4. From a DIFFERENT Instagram account comment TEST. Your own comments are ignored on purpose.
5. DM Logs should show SENT. If not: /api/health, then logs of the worker.

PDFs: DMs carry links and buttons. Host the PDF anywhere public (your site, GitHub Pages, Drive share link)
and put that link in the campaign. Tracked links give you click counts.

Follow gate behaviour: it asks them to follow and tap a button, checks Meta's follow flag, and sends the link
only then. If Instagram returns no follow status it sends the link anyway.

If you used ManyChat or another DM tool on this account, remove it and give OpenReply control in Meta Business
Suite (Settings, Integrations, Conversation routing), or button taps fail with "not the thread owner".

## Keep safe
Back up ~/openreply/.env. If ENCRYPTION_KEY changes, every connected account must reconnect.
Unified login tokens cannot be refreshed: reconnect before the expiry date shown in Settings.
