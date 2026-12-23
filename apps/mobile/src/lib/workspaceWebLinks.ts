import { NEXADLY_ORIGINS, platformOriginsFor } from "../../../../packages/shared/src/nextedlyOrigins";
import { isMetaSocialPublicEnabled } from "./metaPublicAvailability";

const localHosts = new Set(["localhost", "127.0.0.1", "10.0.2.2", "[::1]"]);
function webOrigin(value: string | undefined, development: boolean) {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.username || url.password || url.pathname !== "/" || url.search || url.hash || url.origin !== value.replace(/\/$/, "")) return null;
    return url.protocol === "https:" || development && url.protocol === "http:" && localHosts.has(url.hostname) ? url.origin : null;
  } catch { return null; }
}

export function resolveWorkspaceOrigin(apiBase: string, development: boolean, brandedOrigin?: string, configuredWebOrigin?: string) {
  const branded = webOrigin(brandedOrigin, false);
  if (branded) return branded;
  const configured = webOrigin(configuredWebOrigin, development);
  if (configured) return configured;
  try {
    const api = new URL(apiBase);
    if (api.origin === apiBase.replace(/\/$/, "") && development && api.protocol === "http:" && localHosts.has(api.hostname) && ["3001", "3201"].includes(api.port)) return `http://${api.hostname}:3000`;
    const family = platformOriginsFor(api.origin);
    if (api.origin === apiBase.replace(/\/$/, "") && family?.api === api.origin) return family.whatsapp;
  } catch { /* Unknown API destinations never become browser links. */ }
  return NEXADLY_ORIGINS.whatsapp;
}

const destinations = [
  { path: "/dashboard", title: "Customer workspace", description: "Dashboard, account setup and reports.", icon: "grid-outline", roles: ["BUSINESS_ADMIN"] },
  { path: "/sms", title: "SMS marketing", description: "Web composer, templates, schedules and recorded outcomes.", icon: "chatbubble-ellipses-outline", roles: ["BUSINESS_ADMIN"] },
  { path: "/email-marketing", title: "Email marketing", description: "Web email editor, reusable templates and campaign history.", icon: "mail-outline", roles: ["BUSINESS_ADMIN"] },
  { path: "/instagram/chatbots", title: "Instagram chatbot", description: "Web tools for account-bound visual chatbots and AI replies.", icon: "logo-instagram", roles: ["BUSINESS_ADMIN", "TEAM_LEAD"] },
  { path: "/youtube", title: "YouTube", description: "Web publishing, comment rules and live-chat setup where available.", icon: "logo-youtube", roles: ["BUSINESS_ADMIN"] },
  { path: "/learn", title: "Learn Hub", description: "Guides for setup, conversations and automation.", icon: "school-outline", roles: ["BUSINESS_ADMIN", "TEAM_LEAD", "AGENT"] },
  { path: "/docs", title: "Developer documentation", description: "API and integration instructions. Keep API keys private.", icon: "code-slash-outline", roles: ["BUSINESS_ADMIN", "TEAM_LEAD", "AGENT"] },
] as const;

export function mobileWorkspaceDestinations(role: string, origin: string) {
  return destinations.filter(item => (item.roles as readonly string[]).includes(role)
    && (item.path !== "/instagram/chatbots" || isMetaSocialPublicEnabled()))
    .map(item => ({ ...item, url: new URL(item.path, origin).href }));
}
