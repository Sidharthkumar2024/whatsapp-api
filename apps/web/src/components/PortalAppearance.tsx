"use client";

import { platformOriginsFor } from "@nexaflow/shared";
import { Moon, Sun } from "lucide-react";
import { useEffect, useSyncExternalStore } from "react";
import { cn } from "../lib/utils";

const preferenceKey = "nx-theme";
const preferenceChanged = "nx-theme-changed";
const darkQuery = "(prefers-color-scheme: dark)";

type Preference = "system" | "light" | "dark";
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

/** A sun and moon switch. It follows the device until someone chooses a side. */
export function PortalAppearance({ className }: { className?: string }) {
  const { dark, setPreference } = usePortalAppearance();
  return (
    <button
      type="button"
      role="switch"
      aria-checked={dark}
      aria-label="Dark mode"
      title={dark ? "Dark mode is on. Click for light mode." : "Light mode is on. Click for dark mode."}
      onClick={() => setPreference(dark ? "light" : "dark")}
      className={cn("nx-theme-switch", className)}
    >
      <span aria-hidden="true" className="nx-theme-switch-knob" />
      <Sun aria-hidden="true" className="nx-theme-switch-sun" />
      <Moon aria-hidden="true" className="nx-theme-switch-moon" />
    </button>
  );
}
