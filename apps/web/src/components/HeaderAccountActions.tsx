"use client";

import * as Popover from "@radix-ui/react-popover";
import type { AuthUserPublic } from "@nexaflow/shared";
import { Bell, CreditCard, Inbox, LifeBuoy, LogOut, Settings, Shield, Smartphone, UserCircle, Users, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { platformAppHref } from "../lib/platformOrigins";

export const HEADER_ICON_ACTION = "nx-header-action inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] border border-[#dce6e1] bg-white text-[#456458] transition-colors hover:bg-[#edf6f1]";

/** Shows the name beside the icon where the header has room for it. */
export const HEADER_NAMED_ACTION = "xl:w-auto xl:gap-1.5 xl:px-2.5";
export const HEADER_ACTION_NAME = "hidden text-xs font-medium xl:inline";

const NOTIFICATIONS_CHANGED = "nexa:notifications-changed";
const INBOX_CHANGED = "nexa:inbox-changed";

export function refreshHeaderNotifications() {
  window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED));
}

export function refreshHeaderInbox() {
  window.dispatchEvent(new Event(INBOX_CHANGED));
}

function useHeaderUnreadCount(user: AuthUserPublic, path: string, changedEvent: string) {
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    if (!user.tenantId) return;
    let generation = 0;
    const load = () => {
      const current = ++generation;
      void api.get<{ count: number }>(path)
        .then(({ count }) => {
          if (current === generation && Number.isFinite(count)) setUnread(Math.max(0, count));
        })
        .catch(() => { /* Navigation stays available when the count cannot load. */ });
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") load();
    };
    load();
    const interval = window.setInterval(onVisible, 60_000);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener(changedEvent, load);
    return () => {
      generation++;
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener(changedEvent, load);
    };
  }, [changedEvent, path, user.id, user.tenantId]);

  return unread;
}

function UnreadBadge({ unread, max = 99 }: { unread: number; max?: number }) {
  if (unread <= 0) return null;
  return (
    <span aria-hidden="true" className="absolute -right-1 -top-1 grid min-h-4 min-w-4 place-items-center rounded-full bg-[#0b7555] px-0.5 text-[9px] font-bold leading-none text-white ring-2 ring-[var(--nx-surface)]">
      {unread > max ? `${max}+` : unread}
    </span>
  );
}

export function HeaderInbox({ user, href, className = HEADER_ICON_ACTION }: { user: AuthUserPublic; href: string; className?: string }) {
  const unread = useHeaderUnreadCount(user, "/api/v1/conversations/unread-count", INBOX_CHANGED);
  const description = unread > 0 ? `${unread} unread ${unread === 1 ? "chat" : "chats"}` : undefined;
  return (
    <Link href={platformAppHref(href)} aria-label="Open Inbox" aria-description={description} title={description ?? "Open Inbox"} className={`relative ${className} ${HEADER_NAMED_ACTION}`}>
      <Inbox aria-hidden="true" className="h-4 w-4" />
      <span className={HEADER_ACTION_NAME}>Inbox</span>
      <UnreadBadge unread={unread} max={999} />
    </Link>
  );
}

export function HeaderNotifications({ user, className = HEADER_ICON_ACTION }: { user: AuthUserPublic; className?: string }) {
  const unread = useHeaderUnreadCount(user, "/api/v1/notifications/unread-count", NOTIFICATIONS_CHANGED);
  const description = unread > 0 ? `${unread} unread ${unread === 1 ? "notification" : "notifications"}` : undefined;
  return (
    <Link href={platformAppHref("/notifications")} aria-label="Notifications" aria-description={description} title={description ?? "Notifications"} className={`relative ${className}`}>
      <Bell aria-hidden="true" className="h-4 w-4" />
      <UnreadBadge unread={unread} />
    </Link>
  );
}

const accountLinks = [
  { href: "/dashboard/settings", label: "Account settings", icon: Settings },
  { href: "/settings/teams", label: "Agents & roles", icon: Users },
  { href: "/dashboard/billing", label: "Plan & billing", icon: CreditCard },
  { href: "/dashboard/support", label: "Contact support", icon: LifeBuoy },
] satisfies ReadonlyArray<{ href: string; label: string; icon: LucideIcon }>;

const profileItem = "nx-popover-item flex min-h-10 w-full items-center gap-2 rounded-lg px-3 text-left text-sm font-semibold text-slate-700 hover:bg-slate-100";

export function UserMenu({ user, signOut, workspace, allowedAccountLinks = [] }: {
  user: AuthUserPublic;
  signOut: () => void;
  workspace?: boolean;
  allowedAccountLinks?: string[];
}) {
  const links = [
    { href: "/security", label: "Security", icon: Shield },
    ...accountLinks.filter(({ href }) => allowedAccountLinks.includes(href)),
    ...(workspace ? [{ href: "/mobile", label: "Mobile app guide", icon: Smartphone }] : []),
  ];
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button type="button" aria-label="Open profile menu" className={workspace ? HEADER_ICON_ACTION : "nx-header-action inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#e4e4eb] bg-white text-[#5c5c68] shadow-sm hover:bg-[#f4f4f8]"}>
          {workspace ? (
            <span aria-hidden="true" className="grid h-6 w-6 place-items-center rounded-full bg-[#e3f3eb] text-xs font-bold text-[#126248]">
              {user.name.slice(0, 1).toUpperCase()}
            </span>
          ) : <UserCircle aria-hidden="true" className="h-5 w-5" />}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content aria-label="Profile menu" data-portal-appearance-overlay={workspace || user.role === "AGENT" ? "" : undefined} align="end" sideOffset={8} collisionPadding={12} className="z-50 w-64 max-w-[calc(100vw-1.5rem)] rounded-xl border border-[#dce6e1] bg-white p-2 shadow-lg">
          <div className="mb-1 border-b border-slate-100 px-3 py-2">
            <div className="truncate text-sm font-semibold text-slate-950">{user.name}</div>
            <div className="truncate text-xs text-slate-600">{user.email}</div>
          </div>
          {links.map(({ href, label, icon: Icon }) => (
            <Popover.Close asChild key={href}>
              <Link href={platformAppHref(href)} className={profileItem}>
                <Icon aria-hidden="true" className="h-4 w-4" /> {label}
              </Link>
            </Popover.Close>
          ))}
          <Popover.Close asChild>
            <button type="button" onClick={signOut} className={`${profileItem} nx-button-danger`}>
              <LogOut aria-hidden="true" className="h-4 w-4" /> Log out
            </button>
          </Popover.Close>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
