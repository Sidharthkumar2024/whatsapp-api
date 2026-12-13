"use client";

// Appointments → Booking links: the main public booking page plus a ready
// link for each service and each bookable person, to share on WhatsApp,
// Instagram or a website. Links only narrow what the public page shows.

import { useState } from "react";
import { Check, Copy, ExternalLink } from "lucide-react";
import { Dialog } from "./AppointmentTools";
import { bookingLinkUrl, type BookingLinkChoice } from "../lib/bookingLinks";

interface LinkRow { key: string; label: string; note?: string; choice: BookingLinkChoice }

function CopyLink({ url }: { url: string }) {
  const [state, setState] = useState<"idle" | "copied" | "error">("idle");
  return (
    <button type="button" className="nx-workspace-button min-h-9 gap-1.5 rounded-lg px-2.5 text-xs" onClick={async () => {
      try {
        await navigator.clipboard.writeText(url);
        setState("copied");
      } catch {
        setState("error");
      }
    }}>
      {state === "copied" ? <Check aria-hidden="true" className="size-3.5" /> : <Copy aria-hidden="true" className="size-3.5" />}
      {state === "copied" ? "Copied" : state === "error" ? "Select and copy" : "Copy"}
    </button>
  );
}

function LinkList({ title, rows, origin, tenantId }: { title: string; rows: LinkRow[]; origin: string; tenantId: string }) {
  if (!rows.length) return null;
  return (
    <section className="mt-4 first:mt-0">
      <h3 className="mb-2 text-[11px] font-bold uppercase tracking-[0.08em] text-[var(--nx-subtle)]">{title}</h3>
      <ul className="divide-y divide-[var(--nx-border)] rounded-xl border border-[var(--nx-border)]">
        {rows.map((row) => {
          const url = bookingLinkUrl(origin, tenantId, row.choice);
          return (
            <li key={row.key} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-[var(--nx-text)]">{row.label}</p>
                {row.note && <p className="text-xs text-[var(--nx-muted)]">{row.note}</p>}
                <p className="truncate font-mono text-[11px] text-[var(--nx-subtle)]" title={url}>{url}</p>
              </div>
              <div className="flex gap-1.5">
                <CopyLink url={url} />
                <a href={url} target="_blank" rel="noreferrer" className="nx-workspace-button min-h-9 gap-1.5 rounded-lg px-2.5 text-xs">
                  <ExternalLink aria-hidden="true" className="size-3.5" />Open
                </a>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function BookingLinksDialog({ open, onClose, tenantId, services, staff }: {
  open: boolean;
  onClose: () => void;
  tenantId: string;
  services: Array<{ id: string; name: string; isActive: boolean }>;
  /** Bookable people: public id (booking staff entry) and name. */
  staff: Array<{ id: string; name: string }>;
}) {
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const active = services.filter((s) => s.isActive);
  return (
    <Dialog open={open} title="Booking links" onClose={onClose}>
      <p className="mb-4 text-sm text-[var(--nx-muted)]">
        Share one page for everything, or a link that opens straight on one service or one person.
      </p>
      <LinkList title="Main page" origin={origin} tenantId={tenantId}
        rows={[{ key: "main", label: "All services", note: `${active.length} service${active.length === 1 ? "" : "s"}`, choice: {} }]} />
      <LinkList title="By service" origin={origin} tenantId={tenantId}
        rows={active.map((s) => ({ key: `s-${s.id}`, label: s.name, choice: { service: s.id } }))} />
      <LinkList title="By person" origin={origin} tenantId={tenantId}
        rows={staff.map((p) => ({ key: `p-${p.id}`, label: p.name, note: "Books only with this person", choice: { person: p.id } }))} />
      {active.length === 0 && <p className="mt-3 text-sm text-[var(--nx-muted)]">Add an active service first; the booking page needs at least one.</p>}
    </Dialog>
  );
}
