"use client";

import * as Popover from "@radix-ui/react-popover";
import type { AuthUserPublic } from "@nexaflow/shared";
import { Check, ChevronDown, Download, Plus, QrCode, Settings2, Smartphone } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { api } from "../lib/api";
import { platformAppHref } from "../lib/platformOrigins";
import { ANDROID_PREVIEW_APK_URL } from "../lib/portalLinks";
import type { InboxNumberOption } from "./WhatsAppInbox";
import { QUALITY } from "./numbers/labels";

type HeaderNumber = InboxNumberOption & { qualityRating?: string | null };

type NumberList =
  | { status: "loading" | "error" }
  | { status: "ready"; numbers: HeaderNumber[] };

const itemClass = "nx-popover-item flex min-h-10 min-w-0 items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-sm font-medium text-[var(--nx-text)] transition-colors hover:bg-[var(--nx-surface-raised)] focus-visible:-outline-offset-2";
const numberIcon = "grid size-7 shrink-0 place-items-center rounded-lg bg-[var(--nx-live-soft)] text-[var(--ag-green-strong)]";

type Destination = "/dashboard" | "/dashboard/analytics" | "/inbox";

function WhatsAppNumberMenu({ className, destination }: { className?: string; destination: Destination }) {
  const [open, setOpen] = useState(false);
  const [selectedNumber, setSelectedNumber] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [list, setList] = useState<NumberList>({ status: "loading" });
  const [capacity, setCapacity] = useState<{ used: number; limit: number | null } | null>(null);
  const allNumbersLink = useRef<HTMLAnchorElement>(null);
  const onOverview = destination !== "/inbox";

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    void api.get<HeaderNumber[]>("/api/v1/whatsapp/numbers", { signal: controller.signal })
      .then((numbers) => {
        if (!controller.signal.aborted) setList({ status: "ready", numbers });
      })
      .catch(() => {
        if (!controller.signal.aborted) setList({ status: "error" });
      });
    void api.get<{ used: number; limit: number | null }>("/api/v1/whatsapp/numbers/capacity", { signal: controller.signal })
      .then((result) => {
        if (!controller.signal.aborted) setCapacity(result);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [open, attempt]);

  function changeOpen(nextOpen: boolean) {
    if (nextOpen) {
      const { pathname, search } = window.location;
      const onInbox = pathname === "/inbox" || pathname === "/dashboard/inbox";
      setSelectedNumber(onOverview || onInbox ? (new URLSearchParams(search).get("number") || "") : null);
      setList({ status: "loading" });
      setCapacity(null);
    }
    setOpen(nextOpen);
  }

  return (
    <Popover.Root open={open} onOpenChange={changeOpen}>
      <Popover.Trigger type="button" className={`${className ?? ""}${onOverview ? " xl:w-auto xl:gap-1.5 xl:px-2.5" : ""}`} aria-label="WhatsApp numbers" title="WhatsApp numbers">
        <Smartphone aria-hidden="true" className="h-4 w-4" />
        {onOverview && <>
          <span className="hidden text-xs font-medium xl:inline">Numbers</span>
          <ChevronDown aria-hidden="true" strokeWidth={2.25} className={`hidden size-4 shrink-0 transition-transform motion-reduce:transition-none xl:inline${open ? " rotate-180" : ""}`} />
        </>}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content data-portal-appearance-overlay align="end" sideOffset={8} collisionPadding={12} aria-label="WhatsApp numbers"
          className="z-50 w-80 max-w-[calc(100vw_-_1.5rem)] overflow-y-auto rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-2 text-[var(--nx-text)] shadow-lg [max-height:var(--radix-popover-content-available-height)]">
          <div className="px-2.5 pb-2.5 pt-1.5">
            <p className="text-sm font-semibold">WhatsApp numbers</p>
            <p className="mt-0.5 text-xs leading-relaxed text-[var(--nx-muted)]">{onOverview ? "Filter this dashboard by number." : "Open chats for a WhatsApp number."}</p>
          </div>
          <Popover.Close asChild>
            <Link ref={allNumbersLink} href={platformAppHref(onOverview ? destination : "/inbox?number=")} aria-current={selectedNumber === "" ? "page" : undefined} className={itemClass}>
              <span className={numberIcon}><Smartphone aria-hidden="true" className="size-4" /></span>
              <span className="min-w-0 flex-1 font-semibold">All numbers</span>
              {selectedNumber === "" && <Check aria-hidden="true" className="size-4 shrink-0 text-[var(--ag-green-strong)]" />}
            </Link>
          </Popover.Close>
          {list.status === "loading" && <p role="status" className="px-2.5 py-2 text-xs text-[var(--nx-muted)]">Loading numbers…</p>}
          {list.status === "error" && (
            <div className="flex items-center justify-between gap-2 px-2.5 py-2 text-xs">
              <p role="alert" className="text-red-700 dark:text-red-300">Unable to load WhatsApp numbers.</p>
              <button type="button" className={`${itemClass} text-xs font-semibold text-[var(--ag-green-strong)]`} onClick={() => {
                allNumbersLink.current?.focus();
                setList({ status: "loading" });
                setAttempt((current) => current + 1);
              }}>Retry</button>
            </div>
          )}
          {list.status === "ready" && (
            list.numbers.length ? (
              <ul className="nx-scroll mt-1 max-h-60 space-y-0.5 overflow-y-auto overscroll-contain" aria-label="Available numbers">
                {list.numbers.map((number, index) => {
                  const name = number.label || number.displayPhoneNumber || (number.isPrimary ? "Primary number" : `Number ${index + 1}`);
                  const phone = number.displayPhoneNumber && number.displayPhoneNumber !== name ? number.displayPhoneNumber : null;
                  const selected = selectedNumber === number.id;
                  const disabled = number.status === "DISABLED";
                  const quality = number.qualityRating ? QUALITY[number.qualityRating] : undefined;
                  return (
                    <li key={number.id}>
                      <Popover.Close asChild>
                        <Link href={platformAppHref(`${destination}?${new URLSearchParams({ number: number.id })}`)}
                          aria-current={selected ? "page" : undefined} className={`${itemClass} min-h-[3.25rem]`}>
                          <span className={numberIcon}><Smartphone aria-hidden="true" className="size-4" /></span>
                          <span className="min-w-0 flex-1">
                            <span className="block break-words font-semibold leading-5">{name}</span>
                            {phone && <span className="block text-xs leading-5 tabular-nums text-[var(--nx-muted)]" dir="ltr">{phone}</span>}
                          </span>
                          <span className="flex shrink-0 flex-col items-end gap-0.5 text-[10px] font-medium leading-4">
                            <span className={`rounded-md px-1.5 ${disabled ? "bg-[var(--nx-warning-soft)] text-[var(--nx-warning)]" : "bg-[var(--nx-live-soft)] text-[var(--ag-green-strong)]"}`}>{disabled ? "Disabled" : "Active"}</span>
                            {number.isPrimary && <span className="text-[var(--nx-muted)]">Primary</span>}
                            {!disabled && quality && <span className={`rounded-md px-1.5 ${quality.tone}`}>{quality.label}</span>}
                          </span>
                          <span className="grid size-4 shrink-0 place-items-center text-[var(--ag-green-strong)]">{selected && <Check aria-hidden="true" className="size-4" />}</span>
                        </Link>
                      </Popover.Close>
                    </li>
                  );
                })}
              </ul>
            ) : <p className="px-2.5 py-2 text-xs text-[var(--nx-muted)]">No WhatsApp numbers have been added yet.</p>
          )}
          <div className="mt-1.5 border-t border-[var(--nx-border)] pt-1">
            {capacity?.limit != null && (
              <p className="px-2.5 py-1 text-xs text-[var(--nx-muted)]">
                {capacity.used >= capacity.limit ? "Plan limit reached" : "Numbers on this plan"} · {capacity.used} / {capacity.limit}
              </p>
            )}
            <Popover.Close asChild>
              <Link href={platformAppHref("/whatsapp-numbers")} className={itemClass}><Settings2 aria-hidden="true" className="size-4 shrink-0 text-[var(--nx-muted)]" /> Number health and settings</Link>
            </Popover.Close>
            <Popover.Close asChild>
              <Link href={platformAppHref("/whatsapp-settings")} className={itemClass}>
                <Plus aria-hidden="true" className="size-4 shrink-0 text-[var(--nx-muted)]" /> Add or manage numbers
              </Link>
            </Popover.Close>
            <details className="group mt-1.5 border-t border-[var(--nx-border)] pt-1">
              <summary className={`${itemClass} cursor-pointer list-none [&::-webkit-details-marker]:hidden`}>
                <QrCode aria-hidden="true" className="size-4 shrink-0 text-[var(--nx-muted)]" />
                <span className="flex-1">Use app</span>
                <ChevronDown aria-hidden="true" className="size-4 shrink-0 transition-transform group-open:rotate-180" />
              </summary>
              <div className="mt-1 grid justify-items-center gap-2 rounded-xl bg-[var(--nx-surface-raised)] p-3">
                <Image src="/brand/mobile-app-qr.png" width={148} height={148} alt="QR code for the Nexa Flow mobile guide" unoptimized className="size-[148px] rounded-md bg-white" />
                <p className="text-center text-sm text-[var(--nx-muted)]">Scan with your phone camera to open the Android &amp; iPhone guide.</p>
                <Popover.Close asChild>
                  <a href={ANDROID_PREVIEW_APK_URL} className="nx-workspace-button nx-workspace-button-primary min-h-10">
                    <Download aria-hidden="true" className="size-4" /> Download Android preview
                  </a>
                </Popover.Close>
                <Popover.Close asChild>
                  <Link href={platformAppHref("/mobile")} className="nx-workspace-button min-h-10">Open mobile guide</Link>
                </Popover.Close>
              </div>
            </details>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

export function HeaderWhatsAppNumbers({ user, className, destination = "/inbox" }: {
  user: Pick<AuthUserPublic, "id" | "role" | "tenantId">;
  className?: string;
  destination?: Destination;
}) {
  if (user.role !== "BUSINESS_ADMIN" || !user.tenantId) return null;
  return <WhatsAppNumberMenu key={`${user.tenantId}:${user.id}`} className={className} destination={destination} />;
}
