"use client";

import { useEffect, useMemo, useState } from "react";
import { DashboardShell } from "../../src/components/DashboardShell";
import { useAuth } from "../../src/hooks/useAuth";

// Store Locator admin (T-037). Surfaces the tenant's public locator link,
// an embeddable iframe snippet, and a live preview. The locations shown are
// the tenant's CONNECTED GMB locations (managed in the GMB section).

export default function StoreLocatorAdminPage() {
  const { user, features, loading, signOut } = useAuth({ required: true });
  const [origin, setOrigin] = useState("");
  const [copied, setCopied] = useState<"link" | "embed" | null>(null);

  useEffect(() => {
    if (typeof window !== "undefined") setOrigin(window.location.origin);
  }, []);

  const tenantId = user?.tenantId ?? "";
  const publicUrl = useMemo(
    () => (origin && tenantId ? `${origin}/store/${tenantId}` : ""),
    [origin, tenantId],
  );
  const embedSnippet = useMemo(
    () =>
      publicUrl
        ? `<iframe src="${publicUrl}" width="100%" height="600" style="border:0;border-radius:12px" title="Store locator" loading="lazy"></iframe>`
        : "",
    [publicUrl],
  );

  async function copy(text: string, which: "link" | "embed") {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(which);
      setTimeout(() => setCopied(null), 1500);
    } catch {
      /* clipboard blocked — user can select manually */
    }
  }

  if (loading || !user) return null;

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <div className="mb-6">
        <p className="text-sm font-medium text-indigo-600">GMB</p>
        <h1 className="text-2xl font-semibold text-slate-950">Store locator</h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-500">
          A public, mobile-friendly page where customers find your nearest
          location. It lists your connected Google Business locations and sorts
          them by distance using the visitor&apos;s location.
        </p>
      </div>

      <div className="space-y-5">
        <section className="rounded-lg border border-slate-200 bg-white p-5">
          <h2 className="text-sm font-semibold text-slate-900">Public link</h2>
          <p className="mt-1 text-xs text-slate-500">
            Share this link anywhere — Google Business profile, Instagram bio,
            email footer, or SMS.
          </p>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            <input
              readOnly
              value={publicUrl}
              className="flex-1 rounded-md border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-700"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => copy(publicUrl, "link")}
                className="rounded-md bg-slate-900 px-3 py-2 text-sm font-medium text-white hover:bg-slate-700"
              >
                {copied === "link" ? "Copied!" : "Copy"}
              </button>
              <a
                href={publicUrl || "#"}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-md border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Open
              </a>
            </div>
          </div>
        </section>

        <section className="rounded-lg border border-slate-200 bg-white p-5">
          <h2 className="text-sm font-semibold text-slate-900">Embed on your website</h2>
          <p className="mt-1 text-xs text-slate-500">
            Paste this snippet where you want the locator to appear.
          </p>
          <textarea
            readOnly
            rows={3}
            value={embedSnippet}
            className="mt-3 w-full rounded-md border border-slate-300 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-700"
          />
          <button
            type="button"
            onClick={() => copy(embedSnippet, "embed")}
            className="mt-2 rounded-md bg-slate-900 px-3 py-2 text-sm font-medium text-white hover:bg-slate-700"
          >
            {copied === "embed" ? "Copied!" : "Copy embed code"}
          </button>
        </section>

        <section className="rounded-lg border border-slate-200 bg-white p-5">
          <h2 className="text-sm font-semibold text-slate-900">Live preview</h2>
          <p className="mt-1 text-xs text-slate-500">
            Exactly what your customers see. Update locations in the GMB
            section — connected locations appear here automatically.
          </p>
          {publicUrl ? (
            <iframe
              src={publicUrl}
              title="Store locator preview"
              loading="lazy"
              className="mt-3 h-[600px] w-full rounded-lg border border-slate-200"
            />
          ) : (
            <p className="mt-3 text-sm text-slate-400">Preview unavailable.</p>
          )}
        </section>
      </div>
    </DashboardShell>
  );
}
