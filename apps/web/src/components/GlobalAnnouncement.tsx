"use client";

import { useEffect, useState } from "react";
import { Megaphone, X } from "lucide-react";
import { api } from "../lib/api";
import type { PublicPortalContent } from "../lib/portalExperience";

const DISMISS_KEY_PREFIX = "nexaflow:announcement:";

export function GlobalAnnouncement() {
  const [content, setContent] = useState<PublicPortalContent | null>(null);

  useEffect(() => {
    let alive = true;
    api
      .get<PublicPortalContent>(
        "/api/v1/public/cms/PAGE/system-announcement",
        { auth: false },
      )
      .then((row) => {
        const revision = row.publishedAt ?? row.title;
        if (
          alive &&
          window.sessionStorage.getItem(`${DISMISS_KEY_PREFIX}${revision}`) !==
            "dismissed"
        ) {
          setContent(row);
        }
      })
      .catch(() => {
        // No published announcement is the normal state.
      });
    return () => {
      alive = false;
    };
  }, []);

  if (!content) return null;

  function dismiss() {
    const revision = content?.publishedAt ?? content?.title;
    if (revision) {
      window.sessionStorage.setItem(
        `${DISMISS_KEY_PREFIX}${revision}`,
        "dismissed",
      );
    }
    setContent(null);
  }

  return (
    <section
      aria-label="Platform announcement"
      className="mb-5 flex items-start gap-3 rounded-2xl border border-[#d9d6ff] bg-[linear-gradient(110deg,#f3f1ff,#f7fbff)] px-4 py-3 text-[#29244f] shadow-sm"
    >
      <span className="mt-0.5 grid h-8 w-8 flex-none place-items-center rounded-xl bg-[#0b8560] text-white">
        <Megaphone className="h-4 w-4" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-bold">{content.title}</p>
        {content.excerpt && (
          <p className="mt-0.5 text-xs leading-5 text-[#68647d]">
            {content.excerpt}
          </p>
        )}
      </div>
      <button
        type="button"
        onClick={dismiss}
        aria-label="Dismiss announcement"
        className="grid h-8 w-8 flex-none place-items-center rounded-lg text-[#77738d] transition hover:bg-white hover:text-[#29244f]"
      >
        <X className="h-4 w-4" />
      </button>
    </section>
  );
}
