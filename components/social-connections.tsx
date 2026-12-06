"use client";

import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";

type SocialAccount = { id: string; platform: "FACEBOOK_PAGE" | "THREADS"; username: string; name: string | null; webhookSubscribed: boolean; tokenExpiresAt: string | null };
type SocialSetup = {
  configured: { facebook: boolean; facebookLoginConfig: boolean; threads: boolean; webhookVerifyToken: boolean };
  appDomain: string;
  endpoints: { facebookOAuthCallback: string; threadsOAuthCallback: string; threadsUninstallCallback: string; threadsDeleteCallback: string; webhookCallback: string };
  subscriptions: { facebookPageObject: string[]; threadsFields: string[] };
};
type SocialAutomation = { id: string; name: string; isActive: boolean; socialAccount: { platform: "FACEBOOK_PAGE" | "THREADS"; username: string } };

export function SocialConnections() {
  const searchParams = useSearchParams();
  const socialStatus = searchParams.get("social");
  const missingConfig = searchParams.get("missing");
  const [accounts, setAccounts] = useState<SocialAccount[]>([]);
  const [setup, setSetup] = useState<SocialSetup | null>(null);
  const [automations, setAutomations] = useState<SocialAutomation[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [accountId, setAccountId] = useState("");
  const [name, setName] = useState("Keyword reply");
  const [postId, setPostId] = useState("");
  const [keyword, setKeyword] = useState("INFO");
  const [publicReply, setPublicReply] = useState("Thanks for your comment! I'll get back to you shortly.");
  const [privateReply, setPrivateReply] = useState("Thanks for reaching out! How can we help?");
  const [privateEnabled, setPrivateEnabled] = useState(false);

  const refresh = useCallback(async () => {
    const [a, c] = await Promise.all([fetch("/api/social/accounts"), fetch("/api/social/automations")]);
    const [accountPayload, automationPayload] = await Promise.all([a.json(), c.json()]);
    if (accountPayload.success) {
      setAccounts(accountPayload.data);
      setSetup(accountPayload.setup ?? null);
      setAccountId((current) => current || accountPayload.data[0]?.id || "");
    }
    if (automationPayload.success) setAutomations(automationPayload.data);
    setLoading(false);
  }, [setAccountId]);

  useEffect(() => { void Promise.resolve().then(refresh); }, [refresh]);

  const selected = accounts.find((account) => account.id === accountId);

  async function createAutomation(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const response = await fetch("/api/social/automations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          socialAccountId: accountId,
          name,
          targetPostId: postId.trim() || null,
          keywords: [keyword.trim()],
          publicReplyEnabled: Boolean(publicReply.trim()),
          publicReplyMessage: publicReply,
          privateReplyEnabled: selected?.platform === "FACEBOOK_PAGE" && privateEnabled,
          privateReplyMessage: privateReply,
          isActive: false,
        }),
      });
      const payload = await response.json();
      if (!payload.success) throw new Error(payload.error ?? "Could not create automation");
      setPostId("");
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create automation");
    } finally { setBusy(false); }
  }

  async function toggleAutomation(automation: SocialAutomation) {
    setBusy(true);
    const response = await fetch("/api/social/automations", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: automation.id, isActive: !automation.isActive }),
    });
    const payload = await response.json();
    if (!payload.success) setError(payload.error ?? "Could not update automation");
    await refresh();
    setBusy(false);
  }

  return (
    <section className="panel rounded p-4 sm:p-6 space-y-6">
      <div>
        <h2 className="text-base font-semibold">Facebook & Threads</h2>
        <p className="text-xs text-muted mt-1">Connect Page and Threads accounts, then create keyword-based public replies. Facebook also supports Messenger replies.</p>
        {socialStatus === "missing" && <p role="alert" className="mt-3 rounded border border-warning/30 bg-warning/5 p-3 text-sm text-warning">Add these server environment variables before connecting: {missingConfig ?? "Meta app credentials"}.</p>}
        {socialStatus === "facebook-connected" && <p className="mt-3 text-sm text-success">Facebook Page connection completed.</p>}
        {socialStatus === "threads-connected" && <p className="mt-3 text-sm text-success">Threads connection completed.</p>}
        {socialStatus?.endsWith("-failed") && <p role="alert" className="mt-3 text-sm text-error">The connection failed. Check the OpenReply operational logs and Meta app settings.</p>}
        {socialStatus?.endsWith("-denied") && <p role="alert" className="mt-3 text-sm text-error">The authorization was cancelled.</p>}
        {socialStatus === "threads-owned-elsewhere" && <p role="alert" className="mt-3 text-sm text-error">This Threads profile is already connected to a different OpenReply workspace.</p>}
      </div>
      {setup && (
        <div className="rounded border border-border p-3 space-y-3">
          <h3 className="text-sm font-semibold">Meta developer dashboard checklist</h3>
          <div className="grid gap-2 sm:grid-cols-3 text-xs">
            <p>Facebook app credentials: <strong>{setup.configured.facebook ? "present" : "missing"}</strong></p>
            <p>Facebook Login configuration: <strong>{setup.configured.facebookLoginConfig ? "present" : "missing"}</strong></p>
            <p>Threads app credentials: <strong>{setup.configured.threads ? "present" : "missing"}</strong></p>
            <p>Webhook verify token: <strong>{setup.configured.webhookVerifyToken ? "present" : "missing"}</strong></p>
          </div>
          <p className="text-xs text-muted">The Facebook Login Configuration must include the permissions listed below. The endpoint can confirm Meta&apos;s verification handshake, but app-level field subscriptions must still be checked in Meta for Developers. In Development mode, only app-role testers can exercise live events; broader use requires the relevant App Review/Advanced Access approvals. The per-Page Facebook subscription is checked separately after OAuth.</p>
          <div className="space-y-2 text-xs">
            <p className="font-medium">Meta App Settings → Basic → App Domains</p>
            <code className="block break-all rounded bg-surface p-2">{setup.appDomain}</code>
            <p className="text-muted">This domain must be listed without https:// or a port. Meta rejected the Facebook OAuth redirect when it was missing from App Domains.</p>
            <p className="font-medium">Facebook Login for Business permissions (META_FACEBOOK_LOGIN_CONFIG_ID)</p>
            <p className="text-muted">Create a separate Facebook Pages login configuration and put its ID in META_FACEBOOK_LOGIN_CONFIG_ID. Do not reuse the Instagram META_LOGIN_CONFIG_ID.</p>
            <p className="text-muted">pages_show_list · pages_read_engagement · pages_manage_engagement · pages_manage_metadata · pages_messaging</p>
            <p className="font-medium">Threads API permissions</p>
            <p className="text-muted">threads_basic · threads_content_publish · threads_read_replies · threads_manage_replies · threads_manage_mentions</p>
            <p className="font-medium">Facebook Login → Valid OAuth Redirect URIs</p>
            <code className="block break-all rounded bg-surface p-2">{setup.endpoints.facebookOAuthCallback}</code>
            <p className="font-medium">Threads API → OAuth Redirect Callback URL</p>
            <code className="block break-all rounded bg-surface p-2">{setup.endpoints.threadsOAuthCallback}</code>
            <p className="font-medium">Threads API → Uninstall Callback URL</p>
            <code className="block break-all rounded bg-surface p-2">{setup.endpoints.threadsUninstallCallback}</code>
            <p className="font-medium">Threads API → Delete Callback URL</p>
            <code className="block break-all rounded bg-surface p-2">{setup.endpoints.threadsDeleteCallback}</code>
            <p className="font-medium">Meta Webhooks → Page object: feed, messages</p>
            <p className="font-medium">Meta Threads Webhooks → replies, mentions</p>
            <code className="block break-all rounded bg-surface p-2">{setup.endpoints.webhookCallback}</code>
            <p className="text-muted">Use the same server-side webhook verify token configured in OpenReply. Do not paste it into chat or expose it in screenshots.</p>
          </div>
        </div>
      )}
      <div className="flex flex-wrap gap-3">
        <a href="/api/social/facebook/connect" className="px-4 py-2 rounded text-sm font-medium bg-accent text-white hover:bg-accent-hover">Connect Facebook Pages</a>
        <a href="/api/social/threads/connect" className="px-4 py-2 rounded text-sm font-medium border border-border hover:bg-surface">Connect Threads</a>
      </div>
      {loading ? <p className="text-sm text-muted">Loading social accounts…</p> : (
        <div className="space-y-2">
          {accounts.length === 0 && <p className="text-sm text-muted">No Facebook Pages or Threads profiles connected yet.</p>}
          {accounts.map((account) => (
            <div key={account.id} className="flex items-center justify-between gap-3 rounded border border-border p-3">
              <div><p className="text-sm font-medium">{account.platform === "THREADS" ? "Threads" : "Facebook Page"}: {account.name ?? account.username}</p><p className="text-xs text-muted">{account.platform === "THREADS" ? "@" : ""}{account.username} · {account.platform === "THREADS" ? "OAuth connected · confirm replies and mentions in Meta app webhooks" : account.webhookSubscribed ? "Page subscription active · confirm app-level feed/messages fields in Meta" : "Page webhook subscription pending"}</p></div>
              <span className="text-xs text-success">Connected</span>
            </div>
          ))}
        </div>
      )}
      {accounts.length > 0 && (
        <form onSubmit={createAutomation} className="border-t border-border pt-5 space-y-3">
          <h3 className="text-sm font-semibold">Create a social reply automation</h3>
          <label className="block text-xs text-muted">Account<select className="mt-1 w-full rounded border border-border bg-background p-2 text-sm" value={accountId} onChange={(e) => { setAccountId(e.target.value); setPrivateEnabled(false); }} required>{accounts.map((account) => <option key={account.id} value={account.id}>{account.platform === "THREADS" ? "Threads" : "Facebook"} · {account.name ?? account.username}</option>)}</select></label>
          <label className="block text-xs text-muted">Automation name<input className="mt-1 w-full rounded border border-border bg-background p-2 text-sm" value={name} onChange={(e) => setName(e.target.value)} required maxLength={100} /></label>
          <label className="block text-xs text-muted">Post / thread ID (leave blank to match all posts)<input className="mt-1 w-full rounded border border-border bg-background p-2 text-sm" value={postId} onChange={(e) => setPostId(e.target.value)} maxLength={200} /></label>
          <label className="block text-xs text-muted">Keyword<input className="mt-1 w-full rounded border border-border bg-background p-2 text-sm" value={keyword} onChange={(e) => setKeyword(e.target.value)} required maxLength={50} /></label>
          <label className="block text-xs text-muted">Public reply<input className="mt-1 w-full rounded border border-border bg-background p-2 text-sm" value={publicReply} onChange={(e) => setPublicReply(e.target.value)} maxLength={1000} /></label>
          {selected?.platform === "FACEBOOK_PAGE" && <>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={privateEnabled} onChange={(e) => setPrivateEnabled(e.target.checked)} /> Send a private Messenger reply to the comment</label>
            {privateEnabled && <label className="block text-xs text-muted">Private reply<input className="mt-1 w-full rounded border border-border bg-background p-2 text-sm" value={privateReply} onChange={(e) => setPrivateReply(e.target.value)} maxLength={1000} /></label>}
          </>}
          <p className="text-xs text-muted">New automations are created paused. Review the settings, then activate them below.</p>
          {error && <p role="alert" className="text-sm text-error">{error}</p>}
          <button type="submit" disabled={busy || !accountId || !keyword.trim() || !publicReply.trim()} className="rounded bg-accent px-4 py-2 text-sm font-medium text-white disabled:opacity-50">{busy ? "Saving…" : "Create paused automation"}</button>
        </form>
      )}
      {automations.length > 0 && <div className="border-t border-border pt-5 space-y-2"><h3 className="text-sm font-semibold">Social automations</h3>{automations.map((automation) => <div key={automation.id} className="flex items-center justify-between gap-3 rounded border border-border p-3"><div><p className="text-sm font-medium">{automation.name}</p><p className="text-xs text-muted">{automation.socialAccount.platform === "THREADS" ? "Threads" : "Facebook"} · {automation.socialAccount.username}</p></div><button type="button" disabled={busy} onClick={() => void toggleAutomation(automation)} className={`rounded px-3 py-1.5 text-xs font-medium ${automation.isActive ? "bg-success/10 text-success" : "bg-surface text-muted border border-border"}`}>{automation.isActive ? "Active · Pause" : "Paused · Activate"}</button></div>)}</div>}
    </section>
  );
}
