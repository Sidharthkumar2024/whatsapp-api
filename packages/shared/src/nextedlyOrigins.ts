export const NEXTEDLY_ORIGINS = {
  home: "https://nextedly.com",
  whatsapp: "https://whatsapp.nextedly.com",
  login: "https://login.nextedly.com",
  signup: "https://signup.nextedly.com",
  inbox: "https://inbox.nextedly.com",
  api: "https://api.nextedly.com",
} as const;

export const NEXADLY_ORIGINS = {
  home: "https://nexadly.com",
  whatsapp: "https://whatsapp.nexadly.com",
  login: "https://login.nexadly.com",
  signup: "https://signup.nexadly.com",
  inbox: "https://inbox.nexadly.com",
  partner: "https://partner.nexadly.com",
  api: "https://api.nexadly.com",
} as const;

export type NextedlyWebHost = Exclude<keyof typeof NEXADLY_ORIGINS, "api">;
export type PlatformOrigins = Readonly<Record<keyof typeof NEXTEDLY_ORIGINS, string> & { partner?: string }>;

const originFamilies: readonly PlatformOrigins[] = [NEXADLY_ORIGINS, NEXTEDLY_ORIGINS];
const webHosts: readonly NextedlyWebHost[] = ["home", "whatsapp", "login", "signup", "inbox", "partner"];

export function platformOriginsFor(origin: string): PlatformOrigins | null {
  return originFamilies.find((family) => Object.values(family).includes(origin)) ?? null;
}

export function platformWebHost(origin: string): NextedlyWebHost | null {
  const family = platformOriginsFor(origin);
  return family ? webHosts.find((host) => family[host] === origin) ?? null : null;
}

export const nextedlyWebHost = platformWebHost;
