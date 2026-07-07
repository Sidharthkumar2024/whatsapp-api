"use client";

import { useEffect, useMemo, useState } from "react";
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
  const [copied, setCopied] = useState(false);
  const [previewKey, setPreviewKey] = useState(0);

  const tenantId = user?.tenantId ?? "";

  const scriptUrl = useMemo(() => {
    if (!tenantId) return "";
    const qs = new URLSearchParams();
    if (title) qs.set("title", title);
    if (greeting) qs.set("greeting", greeting);
    if (color) qs.set("color", color);
    if (position) qs.set("position", position);
    return `${API_BASE}/api/v1/public/webchat/${tenantId}/widget.js?${qs.toString()}`;
  }, [tenantId, title, greeting, color, position]);

  const snippet = scriptUrl
    ? `<script src="${scriptUrl}" async></script>`
    : "";

  // Load the actual widget into this admin page as a live preview.
  useEffect(() => {
    if (!scriptUrl) return;
    const s = document.createElement("script");
    s.src = scriptUrl;
    s.async = true;
    document.body.appendChild(s);
    return () => {
      s.remove();
      // Remove any nodes the widget appended (buttons/panels are fixed-position).
      document
        .querySelectorAll('button[aria-label], div[style*="2147483000"]')
        .forEach((n) => n.remove());
    };
  }, [scriptUrl, previewKey]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(snippet);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard blocked */
    }
  }

  if (loading || !user) return null;

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <div className="mb-6">
        <p className="text-sm font-medium text-indigo-600">Omnichannel</p>
        <h1 className="text-2xl font-semibold text-slate-950">Web chat widget</h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-500">
          A floating chat widget for your website. Visitor messages land in your
          shared inbox under the <span className="font-medium">Web chat</span>{" "}
          channel — reply from the same place you handle WhatsApp.
        </p>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="space-y-4 rounded-lg border border-slate-200 bg-white p-5">
          <h2 className="text-sm font-semibold text-slate-900">Appearance</h2>
          <label className="block text-xs font-medium text-slate-600">
            Header title
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={60}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </label>
          <label className="block text-xs font-medium text-slate-600">
            Greeting
            <input
              value={greeting}
              onChange={(e) => setGreeting(e.target.value)}
              maxLength={200}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </label>
          <div className="flex gap-4">
            <label className="block text-xs font-medium text-slate-600">
              Colour
              <input
                type="color"
                value={color}
                onChange={(e) => setColor(e.target.value)}
                className="mt-1 block h-9 w-16 cursor-pointer rounded-md border border-slate-300"
              />
            </label>
            <label className="block text-xs font-medium text-slate-600">
              Position
              <select
                value={position}
                onChange={(e) => setPosition(e.target.value as "right" | "left")}
                className="mt-1 block rounded-md border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="right">Bottom right</option>
                <option value="left">Bottom left</option>
              </select>
            </label>
          </div>
          <button
            type="button"
            onClick={() => setPreviewKey((k) => k + 1)}
            className="rounded-md border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Refresh preview
          </button>
        </section>

        <section className="space-y-3 rounded-lg border border-slate-200 bg-white p-5">
          <h2 className="text-sm font-semibold text-slate-900">Install</h2>
          <p className="text-xs text-slate-500">
            Paste this before the closing <code>&lt;/body&gt;</code> tag on every
            page you want the widget to appear.
          </p>
          <textarea
            readOnly
            rows={3}
            value={snippet}
            className="w-full rounded-md border border-slate-300 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-700"
          />
          <button
            type="button"
            onClick={copy}
            className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-700"
          >
            {copied ? "Copied!" : "Copy embed code"}
          </button>
          <p className="pt-2 text-xs text-slate-400">
            The widget is live on this page (bottom {position}) as a preview.
          </p>
        </section>
      </div>
    </DashboardShell>
  );
}
