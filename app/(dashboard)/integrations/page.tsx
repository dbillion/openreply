"use client";

import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n/provider";

type Key = { id: string; name: string; scopes: string[]; expiresAt: string; revokedAt: string | null };

export default function IntegrationsPage() {
  const { t, locale } = useI18n();
  const [keys, setKeys] = useState<Key[]>([]);
  const [name, setName] = useState("");
  const [days, setDays] = useState(30);
  const [canWrite, setCanWrite] = useState(false);
  const [instagramRead, setInstagramRead] = useState(false);
  const [operationsRead, setOperationsRead] = useState(false);
  const [socialRead, setSocialRead] = useState(false);
  const [socialWrite, setSocialWrite] = useState(false);
  const [socialActivate, setSocialActivate] = useState(false);
  const [token, setToken] = useState("");
  const tokenInputRef = useRef<HTMLInputElement>(null);
  const [showToken, setShowToken] = useState(false);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  async function load() {
    const response = await fetch("/api/integrations/keys");
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    setKeys(data.keys);
  }

  useEffect(() => { void Promise.resolve().then(load).catch(e => setNotice(e.message)); }, []);

  async function create() {
    if (!window.confirm(`Create a workspace key for ${days} days with the selected permissions? Anyone with this key can access the selected workspace data.`)) return;
    setBusy(true); setToken(""); setNotice("");
    try {
      const response = await fetch("/api/integrations/keys", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, days, scopes: ["campaigns:read", ...(canWrite ? ["campaigns:write"] : []), ...(instagramRead ? ["instagram:read"] : []), ...(operationsRead ? ["operations:read"] : []), ...(socialRead ? ["social:read"] : []), ...(socialWrite ? ["social:write"] : []), ...(socialActivate ? ["social:activate"] : [])] }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setToken(data.token);
      setShowToken(true);
      await load();
    } catch (error) { setNotice((error as Error).message); }
    finally { setBusy(false); }
  }

  async function copyToken() {
    if (!token) return;

    // Prefer the modern Clipboard API while still inside the user's click action.
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard API unavailable");
      await navigator.clipboard.writeText(token);
      setNotice("Key copied to clipboard.");
      return;
    } catch {
      // Some browser permission policies reject clipboard writes. Try the
      // synchronous legacy copy path before falling back to manual selection.
    }

    const field = document.createElement("textarea");
    field.value = token;
    field.setAttribute("readonly", "");
    field.style.position = "fixed";
    field.style.top = "0";
    field.style.left = "0";
    field.style.width = "2px";
    field.style.height = "2px";
    field.style.padding = "0";
    field.style.border = "0";
    field.style.opacity = "1";
    field.style.zIndex = "-1";
    document.body.appendChild(field);
    field.focus();
    field.select();
    field.setSelectionRange(0, field.value.length);

    let copied = false;
    try { copied = document.execCommand("copy"); } catch { copied = false; }
    document.body.removeChild(field);

    if (copied) {
      setNotice("Key copied to clipboard.");
      return;
    }

    // Do not leave the user staring at a masked value when automatic copy is
    // blocked. Reveal and select the real input so Ctrl+C is straightforward.
    setShowToken(true);
    tokenInputRef.current?.focus();
    tokenInputRef.current?.select();
    setNotice("Automatic copy was blocked. The key is revealed and selected; press Ctrl+C to copy it.");
  }
  async function revoke(key: Key) {
    if (!window.confirm(t("Revoke this key? Connected clients will lose access immediately."))) return;
    setBusy(true); setNotice("");
    try {
      const response = await fetch(`/api/integrations/keys?id=${encodeURIComponent(key.id)}`, { method: "DELETE" });
      if (!response.ok) throw new Error((await response.json()).error);
      setToken("");
      await load();
    } catch (error) { setNotice((error as Error).message); }
    finally { setBusy(false); }
  }

  return <div className="mx-auto max-w-4xl space-y-6 p-6">
    <h1 className="text-2xl font-semibold">{t("API & MCP")}</h1>
    <p className="text-muted">{"Workspace-scoped service keys with individually selected permissions. MCP can inspect social accounts and manage paused social automations; it cannot send ad-hoc messages or publish content. Only admins and owners can manage keys."}</p>
    {notice && <p role="status">{notice}</p>}
    <section className="space-y-3 rounded border border-border p-4">
      <label className="block">{t("Key name")}<input maxLength={100} disabled={busy} className="w-full rounded border border-border p-2" value={name} onChange={e => setName(e.target.value)} /></label>
      <label className="block"><input type="checkbox" disabled={busy} checked={canWrite} onChange={e => setCanWrite(e.target.checked)} className="mr-2" />{t("Allow editing campaigns (write access)")}</label>
      <label className="block"><input type="checkbox" disabled={busy} checked={instagramRead} onChange={e => setInstagramRead(e.target.checked)} className="mr-2" />{"Read Instagram posts, conversations and message history (instagram:read)"}</label>
      <label className="block"><input type="checkbox" disabled={busy} checked={operationsRead} onChange={e => setOperationsRead(e.target.checked)} className="mr-2" />{"Read worker health and delivery errors (operations:read)"}</label>
      <label className="block"><input type="checkbox" disabled={busy} checked={socialRead} onChange={e => setSocialRead(e.target.checked)} className="mr-2" />{"Read Facebook Page and Threads accounts, automations and delivery reports (social:read)"}</label>
      <label className="block"><input type="checkbox" disabled={busy} checked={socialWrite} onChange={e => setSocialWrite(e.target.checked)} className="mr-2" />{"Create and edit Facebook and Threads automations (social:write; created paused)"}</label>
      <label className="block"><input type="checkbox" disabled={busy} checked={socialActivate} onChange={e => setSocialActivate(e.target.checked)} className="mr-2" />{"Activate or pause social automations (social:activate; activation can trigger future replies)"}</label>
      <label className="block">{t("Key lifetime")}<select disabled={busy} value={days} onChange={e => setDays(Number(e.target.value))} className="ml-3 rounded border border-border p-2">
        {[30, 60, 90].map(value => <option key={value} value={value}>{t("{days} days", { days: value })}</option>)}
      </select></label>
      <p className="text-sm text-muted">{t("Applies only to new keys. Existing expiration dates do not change.")}</p>
      <button disabled={busy || !name.trim()} onClick={create} className="rounded bg-accent px-4 py-2 text-white disabled:opacity-50">{t("Create key for {days} days", { days })}</button>
      {token && <div role="group" aria-label={t("New service key")} className="space-y-2">
        <p>{t("Shown once. Store securely; never put keys in URLs, screenshots or GitHub.")}</p>
        <input ref={tokenInputRef} aria-label={t("New service key")} type={showToken ? "text" : "password"} readOnly value={token} autoComplete="off" spellCheck={false} className="w-full rounded border border-border p-2 font-mono" />
        <div className="flex flex-wrap gap-3">
          <button type="button" onClick={() => void copyToken()} className="rounded border border-border px-3 py-2">{t("Copy")}</button>
          <button type="button" onClick={() => setShowToken(value => !value)} className="rounded border border-border px-3 py-2">{showToken ? "Mask key" : "Reveal key"}</button>
          <button type="button" onClick={() => { setToken(""); setShowToken(false); }} className="rounded border border-border px-3 py-2">{"Dismiss"}</button>
        </div>
      </div>}
    </section>
    <section className="space-y-3">{keys.map(key => <div key={key.id} className="rounded border border-border p-4">
      <strong>{key.name}</strong>
      <p className="text-sm">{key.scopes.join(" · ")} · {t("Expires: {date}", { date: new Date(key.expiresAt).toLocaleDateString(locale) })}</p>
      {key.revokedAt ? <span>{t("Revoked")}</span> : <button disabled={busy} onClick={() => revoke(key)} className="text-red-500">{t("Revoke key")}</button>}
    </div>)}</section>
    <section className="space-y-2 text-sm">
      <h2 className="font-semibold">{t("Connection")}</h2>
      <p>MCP: <code>/api/mcp</code> · REST: <code>/api/v1/campaigns</code></p>
      <p>{t("Streamable HTTP with an Authorization: Bearer header. This server does not provide OAuth; use a client that supports custom headers.")}</p>
      <p>{t("Campaign lists are limited to 100. Use get_campaign for complete settings and destination links; clicks are raw requests, not unique recipients.")}</p>
    </section>
  </div>;
}
