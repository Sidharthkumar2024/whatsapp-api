"use client";

import { useEffect, useState } from "react";
import { Megaphone, AlertTriangle, X } from "lucide-react";
import { api } from "../lib/api";
import type { PublicPortalContent } from "../lib/portalExperience";

const DISMISS_KEY_PREFIX = "nexaflow:announcement:";

interface Announcement { id: string; title: string; body: string; tone: string; updatedAt: string }

const dismissed = (key: string) => {
  try { return window.sessionStorage.getItem(DISMISS_KEY_PREFIX + key) === "dismissed"; } catch { return false; }
};

/** Super Admin's scheduled announcements, plus the older website-wide notice from the CMS. */
export function GlobalAnnouncement({ siteNotice = true }: { siteNotice?: boolean }) {
  const [items, setItems] = useState<Array<{ key: string; title: string; body: string | null; important: boolean }>>([]);

  useEffect(() => {
    let alive = true;
    const add = (found: typeof items) => {
      if (alive) setItems((current) => [...current, ...found.filter((item) => !dismissed(item.key) && !current.some((shown) => shown.key === item.key))]);
    };
    // Having nothing to announce is the normal state, so failures stay quiet.
    api.get<Announcement[]>("/api/v1/announcements")
      .then((rows) => add(rows.map((row) => ({ key: `${row.id}:${row.updatedAt}`, title: row.title, body: row.body, important: row.tone === "IMPORTANT" }))))
      .catch(() => undefined);
    if (siteNotice) {
      api.get<PublicPortalContent>("/api/v1/public/cms/PAGE/system-announcement", { auth: false })
        .then((row) => add([{ key: row.publishedAt ?? row.title, title: row.title, body: row.excerpt ?? null, important: false }]))
        .catch(() => undefined);
    }
    return () => { alive = false; };
  }, [siteNotice]);

  function dismiss(key: string) {
    try { window.sessionStorage.setItem(DISMISS_KEY_PREFIX + key, "dismissed"); } catch { /* hidden on this page only */ }
    setItems((current) => current.filter((item) => item.key !== key));
  }

  return items.map((item) => (
    <section key={item.key} aria-label="Platform announcement"
      className={`mb-4 flex items-start gap-3 rounded-2xl border px-4 py-3 text-[var(--nx-text)] ${item.important ? "border-amber-400 bg-[var(--nx-surface-raised)]" : "border-[var(--nx-control-selected-border)] bg-[var(--nx-live-soft)]"}`}>
      {item.important ? <AlertTriangle aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-amber-600" /> : <Megaphone aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-[var(--ag-green-strong)]" />}
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">{item.title}</p>
        {item.body && <p className="mt-0.5 whitespace-pre-line text-sm leading-relaxed text-[var(--nx-muted)]">{item.body}</p>}
      </div>
      <button type="button" onClick={() => dismiss(item.key)} aria-label="Dismiss announcement" className="grid size-8 shrink-0 place-items-center rounded-lg text-[var(--nx-muted)] hover:bg-[var(--nx-surface)] focus-visible:outline-2 focus-visible:outline-[var(--nx-focus-ring)]"><X aria-hidden="true" className="size-4" /></button>
    </section>
  ));
}
