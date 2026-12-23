"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { DashboardShell } from "../../src/components/DashboardShell";
import { useAuth } from "../../src/hooks/useAuth";
import { API_BASE } from "../../src/lib/api";

// Web-chat widget admin (T-042). Surfaces the embed snippet for the native
// web-chat widget + a live preview. Messages sent through the widget land in
// the unified inbox (channel = WEBCHAT).

export default function WebchatAdminPage() {
  const { user, features, loading, signOut } = useAuth({ required: true });
  const [title, setTitle] = useState("Chat with us");
  const [greeting, setGreeting] = useState("Hi! How can we help?");
  const [color, setColor] = useState("#6366f1");
  const [position, setPosition] = useState<"right" | "left">("right");
  const [icon, setIcon] = useState<"chat" | "help" | "support" | "sparkles">("chat");
  const [copiedSnippet, setCopiedSnippet] = useState("");
  const [copyError, setCopyError] = useState(false);
  const [previewKey, setPreviewKey] = useState(0);
  const [previewResult, setPreviewResult] = useState<{ id: string; state: "ready" | "error" } | null>(null);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const snippetRef = useRef<HTMLTextAreaElement>(null);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mounted = useRef(true);

  const tenantId = user?.tenantId ?? "";

  const scriptUrl = useMemo(() => {
    if (!tenantId) return "";
    const qs = new URLSearchParams();
    if (title) qs.set("title", title);
    qs.set("greeting", greeting);
    if (color) qs.set("color", color);
    if (position) qs.set("position", position);
    qs.set("icon", icon);
    return `${API_BASE}/api/v1/public/webchat/${tenantId}/widget.js?${qs.toString()}`;
  }, [tenantId, title, greeting, color, position, icon]);

  const snippet = scriptUrl
    ? `<script src="${scriptUrl.replaceAll("&", "&amp;")}" async></script>`
    : "";

  const previewId = `${previewKey}:${scriptUrl}`;
  const previewConfig = JSON.stringify({ id: previewId, src: `${scriptUrl}&preview=1` }).replaceAll("<", "\\u003c");
  const previewDocument = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Website chat preview</title><style>body{margin:0;background:#f1f5f9;color-scheme:light}</style></head><body><script>(function(){var cfg=${previewConfig};function report(state){parent.postMessage({type:"nexa-webchat-preview",id:cfg.id,state:state},"*");}var script=document.createElement("script");script.src=cfg.src;script.setAttribute("data-nx-webchat-preview","");script.onload=function(){report(document.querySelector("[data-nx-webchat-launcher]")?"ready":"error");};script.onerror=function(){report("error");};document.body.appendChild(script);})();</script></body></html>`;
  const previewState = previewResult?.id === previewId ? previewResult.state : "loading";

  useEffect(() => {
    if (!scriptUrl) return;
    const receive = (event: MessageEvent) => {
      // The sandbox has an opaque origin: match the actual iframe window and
      // this revision instead of accepting messages from another page/frame.
      if (event.source !== frameRef.current?.contentWindow || event.data?.type !== "nexa-webchat-preview" || event.data.id !== previewId) return;
      if (event.data.state !== "ready" && event.data.state !== "error") return;
      clearTimeout(timer);
      setPreviewResult({ id: previewId, state: event.data.state });
    };
    const timer = setTimeout(() => setPreviewResult({ id: previewId, state: "error" }), 10000);
    window.addEventListener("message", receive);
    return () => { clearTimeout(timer); window.removeEventListener("message", receive); };
  }, [previewId, scriptUrl]);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; if (copyTimer.current) clearTimeout(copyTimer.current); };
  }, []);

  async function copy() {
    setCopyError(false);
    try {
      await navigator.clipboard.writeText(snippet);
      if (!mounted.current) return;
      setCopiedSnippet(snippet);
      if (copyTimer.current) clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopiedSnippet(""), 1500);
    } catch {
      if (!mounted.current) return;
      setCopyError(true);
      snippetRef.current?.focus();
      snippetRef.current?.select();
    }
  }

  if (loading || !user) return null;

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <div className="mb-6">
        <p className="text-sm font-medium text-[var(--ag-green-strong)]">Omnichannel</p>
        <h1 className="text-2xl font-semibold text-[var(--nx-text)]">Web chat widget</h1>
        <p className="mt-1 max-w-2xl text-sm text-[var(--nx-muted)]">
          A floating chat widget for your website. Visitor messages land in your
          shared inbox under the <span className="font-medium">Web chat</span>{" "}
          channel — reply from the same place you handle WhatsApp.
        </p>
        <Link href="/flows" className="nx-workspace-button mt-3 inline-flex">Build a website chatbot</Link>
        <p className="mt-2 text-xs text-[var(--nx-muted)]">Open a chatbot in the visual builder, then select Website live chat under Reply channels.</p>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="nx-surface min-w-0 space-y-4 p-5">
          <h2 className="text-sm font-semibold text-[var(--nx-text)]">Appearance</h2>
          <label className="block text-xs font-medium text-[var(--nx-muted)]">
            Header title
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={60}
              placeholder="Chat with us"
              className="nx-input mt-1 min-h-10 w-full py-2 text-sm"
            />
          </label>
          <label className="block text-xs font-medium text-[var(--nx-muted)]">
            Greeting
            <input
              value={greeting}
              onChange={(e) => setGreeting(e.target.value)}
              maxLength={200}
              className="nx-input mt-1 min-h-10 w-full py-2 text-sm"
            />
          </label>
          <div className="flex gap-4">
            <label className="block text-xs font-medium text-[var(--nx-muted)]">
              Colour
              <input
                type="color"
                value={color}
                onChange={(e) => setColor(e.target.value)}
                className="mt-1 block h-10 w-16 cursor-pointer rounded-md border border-[var(--nx-border-strong)] bg-[var(--nx-surface-raised)]"
              />
            </label>
            <label className="block min-w-0 text-xs font-medium text-[var(--nx-muted)]">
              Position
              <select
                value={position}
                onChange={(e) => setPosition(e.target.value as "right" | "left")}
                className="nx-input mt-1 block text-sm"
              >
                <option value="right">Bottom right</option>
                <option value="left">Bottom left</option>
              </select>
            </label>
          </div>
          <label className="block text-xs font-medium text-[var(--nx-muted)]">
            Chat button icon
            <select value={icon} onChange={(e) => setIcon(e.target.value as typeof icon)} className="nx-input mt-1 block text-sm">
              <option value="chat">💬 Chat</option>
              <option value="help">? Help</option>
              <option value="support">🎧 Support</option>
              <option value="sparkles">✨ Sparkles</option>
            </select>
          </label>
          <button
            type="button"
            onClick={() => setPreviewKey((k) => k + 1)}
            className="nx-workspace-button"
          >
            Refresh preview
          </button>
        </section>

        <section className="nx-surface min-w-0 space-y-3 p-5">
          <h2 className="text-sm font-semibold text-[var(--nx-text)]">Install</h2>
          <p className="text-xs text-[var(--nx-muted)]">
            Paste this before the closing <code>&lt;/body&gt;</code> tag on every
            page you want the widget to appear.
          </p>
          <textarea
            ref={snippetRef}
            aria-label="Website chat embed code"
            readOnly
            rows={3}
            value={snippet}
            className="nx-input w-full py-2 font-mono text-xs"
          />
          <button
            type="button"
            onClick={copy}
            disabled={!snippet}
            className="nx-workspace-button nx-workspace-button-primary disabled:opacity-50"
          >
            {copiedSnippet === snippet && snippet ? "Copied!" : "Copy embed code"}
          </button>
          {copyError && <p role="alert" className="text-xs text-[var(--nx-danger-text)]">Clipboard access was blocked. The embed code is selected; copy it manually.</p>}
          <p role="status" aria-live="polite" className="text-xs text-[var(--nx-muted)]">{copiedSnippet === snippet && snippet ? "Embed code copied." : "Changes appear in this preview. Copy and replace the embed code on your website to apply them."}</p>
          <p className="pt-2 text-xs text-[var(--nx-muted)]">
            The installed widget opens at the bottom {position} of your website.
          </p>
        </section>
      </div>
      {scriptUrl && <section className="nx-surface mt-5 space-y-2 rounded-lg border border-[var(--nx-border)] p-4">
        <h2 className="text-sm font-semibold text-[var(--nx-text)]">Widget preview</h2>
        <p className="text-xs text-[var(--nx-muted)]">Open the chat bubble to see your greeting. This preview does not send messages.</p>
        {previewState === "error" ? <p role="alert" className="text-sm text-[var(--nx-danger-text)]">Widget preview could not load. Check the API connection, then choose Refresh preview.</p> : <p role="status" className="text-xs text-[var(--nx-muted)]">{previewState === "ready" ? "Preview ready." : "Loading widget preview…"}</p>}
        <iframe ref={frameRef} key={previewKey} title="Website chat preview" sandbox="allow-scripts allow-forms" srcDoc={previewDocument} className="h-[30rem] w-full rounded-md border border-[var(--nx-border)] bg-slate-100" />
      </section>}
    </DashboardShell>
  );
}
