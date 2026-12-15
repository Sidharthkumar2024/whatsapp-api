import { platformOriginsFor } from "@nexaflow/shared";

export function inboxDefaultNumberKey(userId: string, tenantId: string) {
  return `nx-inbox-default-number:${tenantId}:${userId}`;
}

function preferenceCookie(userId: string, tenantId: string) {
  return `nx-inbox-default-v1-${encodeURIComponent(`${tenantId}:${userId}`)}`;
}

function sharedDomain() {
  if (typeof window === "undefined" || window.location.protocol !== "https:") return null;
  const family = platformOriginsFor(window.location.origin);
  return family ? new URL(family.whatsapp).hostname.split(".").slice(1).join(".") : null;
}

function cookieValue(name: string): string | null {
  try {
    const row = document.cookie.split("; ").find(value => value.startsWith(`${name}=`));
    const value = row ? decodeURIComponent(row.slice(name.length + 1)) : null;
    return value && /^[A-Za-z0-9_-]{1,160}$/.test(value) ? value : null;
  } catch { return null; }
}

/** A nonsecret preference; Inbox still verifies number access against its API list. */
export function saveInboxDefaultNumber(userId: string, tenantId: string, numberId: string) {
  if (!userId || !tenantId || !/^[A-Za-z0-9_-]{1,160}$/.test(numberId)) throw new Error("Choose a valid Inbox number.");
  const domain = sharedDomain();
  if (domain) {
    const name = preferenceCookie(userId, tenantId);
    try { document.cookie = `${name}=${encodeURIComponent(numberId)}; Domain=${domain}; Path=/; Max-Age=31536000; SameSite=Lax; Secure`; } catch { /* Verify rather than assume browser persistence. */ }
    if (cookieValue(name) !== numberId) throw new Error("This browser could not share the Inbox default across Nexa Flow sites. Allow site cookies and try again.");
    try { localStorage.setItem(inboxDefaultNumberKey(userId, tenantId), numberId); } catch { /* The shared preference was saved. */ }
    return;
  }
  localStorage.setItem(inboxDefaultNumberKey(userId, tenantId), numberId);
}

export function readInboxDefaultNumber(userId: string, tenantId: string): string | null {
  if (typeof window === "undefined" || !userId || !tenantId) return null;
  const domain = sharedDomain();
  if (domain) {
    const shared = cookieValue(preferenceCookie(userId, tenantId));
    if (shared) return shared;
  }
  let local: string | null = null;
  try { local = localStorage.getItem(inboxDefaultNumberKey(userId, tenantId)); } catch { return null; }
  if (!local || !/^[A-Za-z0-9_-]{1,160}$/.test(local)) return null;
  if (domain) {
    try { saveInboxDefaultNumber(userId, tenantId, local); } catch { return null; }
  }
  return local;
}
