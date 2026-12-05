import { api, browserSessionIsCurrent, getBrowserAccessToken, type BrowserSessionSnapshot } from "./api";

/** Obtain fresh auth before a provider command, then prevent auth replay of that command. */
export async function explicitCommercePost<T>(path: string, body: unknown, session: BrowserSessionSnapshot) {
  const token = await getBrowserAccessToken();
  if (!token || !browserSessionIsCurrent(session)) throw new Error("The browser account changed. Reopen the catalog before continuing.");
  return api.post<T>(path, body, { auth: false, headers: { Authorization: `Bearer ${token}` } });
}

export interface CommerceProduct { id: string; retailerId: string; title: string; description: string | null; priceLabel: string | null; imageUrl: string | null; available: boolean; inStock?: boolean }
export interface InboxCommerceData { catalogs: Array<{ id: string; name: string }>; catalogId: string | null; products: CommerceProduct[]; nextCursor: string | null; phoneNumberId: string; unavailableReason: string | null }
export interface CommerceSendResult { messageId: string; outcome: "CONFIRMED" | "UNCONFIRMED" | "REJECTED"; error: string | null }
