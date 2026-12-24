"use client";

import * as Popover from "@radix-ui/react-popover";
import { platformOriginsFor } from "@nexaflow/shared";
import { Monitor, Moon, Sun } from "lucide-react";
import { useEffect, useSyncExternalStore } from "react";
import { cn } from "../lib/utils";

const preferenceKey = "nx-theme";
const preferenceChanged = "nx-theme-changed";
const darkQuery = "(prefers-color-scheme: dark)";
const choices = [
  { value: "system", label: "System", icon: Monitor },
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
] as const;

type Preference = (typeof choices)[number]["value"];
type Appearance = Preference | "system-dark";
let sessionPreference: Preference | undefined;

function isPreference(value: unknown): value is Preference {
  return value === "system" || value === "light" || value === "dark";
}

function subscribe(onChange: () => void) {
  const media = window.matchMedia(darkQuery);
  media.addEventListener("change", onChange);
  window.addEventListener(preferenceChanged, onChange);
  window.addEventListener("storage", onChange);
  window.addEventListener("focus", onChange);
  return () => {
    media.removeEventListener("change", onChange);
    window.removeEventListener(preferenceChanged, onChange);
    window.removeEventListener("storage", onChange);
    window.removeEventListener("focus", onChange);
  };
}

function getAppearance(): Appearance {
  const cookie = document.cookie.split("; ").find((entry) => entry.startsWith(`${preferenceKey}=`));
  let preference: unknown = sessionPreference ?? cookie?.slice(preferenceKey.length + 1);
  if (!isPreference(preference)) {
    try {
      preference = localStorage.getItem(preferenceKey);
    } catch {
      preference = undefined;
    }
  }
  if (preference === "light" || preference === "dark") return preference;
  return window.matchMedia(darkQuery).matches ? "system-dark" : "system";
}

function setPreference(preference: Preference) {
  // The dashboard and Inbox use separate origins on hosted Nexadly.
  const { origin, protocol } = window.location;
  const family = platformOriginsFor(origin);
  const domain = family ? `; Domain=${new URL(family.whatsapp).hostname.split(".").slice(1).join(".")}` : "";
  const secure = protocol === "https:" ? "; Secure" : "";
  document.cookie = `${preferenceKey}=${preference}; Path=/; Max-Age=31536000; SameSite=Lax${domain}${secure}`;
  try {
    localStorage.setItem(preferenceKey, preference);
    sessionPreference = undefined;
  } catch {
    sessionPreference = preference;
  }
  delete document.documentElement.dataset.portalCanvas;
  window.dispatchEvent(new Event(preferenceChanged));
}

export function usePortalAppearance() {
  const appearance = useSyncExternalStore(subscribe, getAppearance, () => "system" as const);
  return {
    preference: appearance === "system-dark" ? "system" : appearance,
    dark: appearance === "dark" || appearance === "system-dark",
    setPreference,
  };
}

// The theme the last portal shell used. Some portals are always light, so a
// loading screen follows the shell the person just left, not only the device.
let shellTheme: "light" | "dark" | null = null;

export function useRememberPortalTheme(theme: "light" | "dark") {
  useEffect(() => { shellTheme = theme; }, [theme]);
}

export function lastPortalTheme() {
  return shellTheme;
}

export function PortalAppearance({ className }: { className?: string }) {
  const { preference, setPreference } = usePortalAppearance();
  const Icon = choices.find(({ value }) => value === preference)?.icon ?? Monitor;
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button type="button" aria-label="Appearance" title="Appearance" className={cn("nx-portal-appearance-trigger", className)}>
          <Icon aria-hidden="true" className="h-4 w-4" />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          data-portal-appearance-overlay
          aria-label="Appearance"
          align="end"
          sideOffset={8}
          collisionPadding={12}
          className="nx-portal-appearance-menu z-50 w-40 rounded-xl border p-1.5 shadow-lg"
        >
          {choices.map(({ value, label, icon: ChoiceIcon }) => (
            <Popover.Close asChild key={value}>
              <button
                type="button"
                aria-pressed={preference === value}
                onClick={() => setPreference(value)}
                className="nx-portal-appearance-option flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-sm"
              >
                <ChoiceIcon aria-hidden="true" className="h-4 w-4" />
                {label}
              </button>
            </Popover.Close>
          ))}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** The same choice laid out in place, for the phone menu where a popover cannot open. */
export function PortalAppearanceChoices() {
  const { preference, setPreference } = usePortalAppearance();
  return (
    <div role="group" aria-label="Appearance" className="flex gap-1">
      {choices.map(({ value, label, icon: ChoiceIcon }) => (
        <button
          key={value}
          type="button"
          aria-label={label}
          aria-pressed={preference === value}
          onClick={() => setPreference(value)}
          className="nx-portal-appearance-option grid size-10 place-items-center rounded-md"
        >
          <ChoiceIcon aria-hidden="true" className="h-4 w-4" />
        </button>
      ))}
    </div>
  );
}
