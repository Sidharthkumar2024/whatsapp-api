"use client";

import * as Popover from "@radix-ui/react-popover";
import type { AuthUserPublic } from "@nexaflow/shared";
import { Check, ChevronDown, Plus, Smartphone } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { api } from "../lib/api";
import { platformAppHref } from "../lib/platformOrigins";
import type { InboxNumberOption } from "./WhatsAppInbox";
import { QUALITY } from "./numbers/labels";

type HeaderNumber = InboxNumberOption & { qualityRating?: string | null };

type NumberList =
  | { status: "loading" | "error" }
  | { status: "ready"; numbers: HeaderNumber[] };

const itemClass = "nx-popover-item flex min-h-9 items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-sm font-medium text-slate-700 hover:bg-emerald-50 dark:text-slate-200 dark:hover:bg-slate-800";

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
          className="z-50 w-72 max-w-[calc(100vw_-_1.5rem)] rounded-xl border border-[#dce6e1] bg-white p-2 shadow-lg dark:border-slate-700 dark:bg-slate-900">
          <div className="px-2.5 pb-2 pt-1">
            <p className="text-sm font-semibold text-slate-900 dark:text-white">WhatsApp numbers</p>
            <p className="text-xs text-slate-600 dark:text-slate-400">{onOverview ? "Choose which number to show on this page." : "Choose which chats to open in Inbox."}</p>
          </div>
          <Popover.Close asChild>
            <Link ref={allNumbersLink} href={platformAppHref(destination)} aria-current={selectedNumber === "" ? "page" : undefined} className={itemClass}>
              All numbers
              {selectedNumber === "" && <Check aria-hidden="true" className="h-4 w-4 shrink-0" />}
            </Link>
          </Popover.Close>
          {list.status === "loading" && <p role="status" className="px-2.5 py-2 text-xs text-slate-600 dark:text-slate-400">Loading numbers…</p>}
          {list.status === "error" && (
            <div className="flex items-center justify-between gap-2 px-2.5 py-2 text-xs">
              <p role="alert" className="text-red-700 dark:text-red-300">Unable to load WhatsApp numbers.</p>
              <button type="button" className="font-semibold underline" onClick={() => {
                allNumbersLink.current?.focus();
                setList({ status: "loading" });
                setAttempt((current) => current + 1);
              }}>Retry</button>
            </div>
          )}
          {list.status === "ready" && (
            list.numbers.length ? (
              <ul className="max-h-56 overflow-y-auto">
                {list.numbers.map((number, index) => {
                  const name = [number.label, number.displayPhoneNumber].filter(Boolean).join(" · ");
                  const selected = selectedNumber === number.id;
                  const disabled = number.status === "DISABLED";
                  const quality = number.qualityRating ? QUALITY[number.qualityRating] : undefined;
                  return (
                    <li key={number.id}>
                      <Popover.Close asChild>
                        <Link href={platformAppHref(`${destination}?${new URLSearchParams({ number: number.id })}`)}
                          aria-current={selected ? "page" : undefined} className={itemClass}>
                          <span className="min-w-0">
                            <span className="block truncate">{name || (number.isPrimary ? "Primary number" : `Number ${index + 1}`)}</span>
                            <span className="block text-xs font-normal text-slate-600 dark:text-slate-400">
                              <span className={disabled ? "text-amber-800 dark:text-amber-300" : "text-emerald-800 dark:text-emerald-300"}>
                                {disabled ? "Disabled" : "Active"}
                              </span>{number.isPrimary && " · Primary"}
                            </span>
                            {!disabled && quality && <span className={`mt-0.5 inline-block rounded-full px-1.5 text-xs font-medium ${quality.tone}`}>{quality.label}</span>}
                          </span>
                          {selected && <Check aria-hidden="true" className="h-4 w-4 shrink-0" />}
                        </Link>
                      </Popover.Close>
                    </li>
                  );
                })}
              </ul>
            ) : <p className="px-2.5 py-2 text-xs text-slate-600 dark:text-slate-400">No WhatsApp numbers have been added yet.</p>
          )}
          <div className="mt-1 border-t border-[#dce6e1] pt-1 dark:border-slate-700">
            {capacity?.limit != null && (
              <p className="px-2.5 py-1 text-xs text-slate-600 dark:text-slate-400">
                {capacity.used >= capacity.limit ? "Plan limit reached" : "Numbers on this plan"} · {capacity.used} / {capacity.limit}
              </p>
            )}
            <Popover.Close asChild>
              <Link href={platformAppHref("/whatsapp-numbers")} className={itemClass}>Number health and settings</Link>
            </Popover.Close>
            <Popover.Close asChild>
              <Link href={platformAppHref("/whatsapp-settings")} className={itemClass}>
                Add or manage numbers <Plus aria-hidden="true" className="h-4 w-4 shrink-0" />
              </Link>
            </Popover.Close>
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
