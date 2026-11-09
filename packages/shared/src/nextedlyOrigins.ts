export const NEXTEDLY_ORIGINS = {
  home: "https://nextedly.com",
  whatsapp: "https://whatsapp.nextedly.com",
  login: "https://login.nextedly.com",
  signup: "https://signup.nextedly.com",
  inbox: "https://inbox.nextedly.com",
  api: "https://api.nextedly.com",
} as const;

export type NextedlyWebHost = Exclude<keyof typeof NEXTEDLY_ORIGINS, "api">;

export function nextedlyWebHost(origin: string): NextedlyWebHost | null {
  const hosts: NextedlyWebHost[] = ["home", "whatsapp", "login", "signup", "inbox"];
  return hosts.find((host) => NEXTEDLY_ORIGINS[host] === origin) ?? null;
}
