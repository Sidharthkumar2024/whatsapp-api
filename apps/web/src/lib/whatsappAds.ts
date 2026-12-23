import { API_BASE, ApiClientError, api, assertBrowserSessionCurrent, getBrowserAccessToken, type BrowserSessionSnapshot } from "./api";

export const WHATSAPP_ADS_PATH = "/api/v1/whatsapp-ads";
export interface WhatsAppAdNumber {
  id: string; phoneNumberId: string; label: string | null; displayPhoneNumber: string | null;
  isPrimary: boolean; status: string; available: boolean; reason: string | null;
  senderRevision: string | null; testPhoneNumber: string | null;
}
export interface WhatsAppAdsOptions {
  canManage: boolean; canCreateFlow: boolean; canExport: boolean;
  numbers: WhatsAppAdNumber[]; flows: Array<{ id: string; name: string }>;
  capabilities: { followUp: false; platformBreakdown: false; spend: false; attribution: "CONVERSATION_FIRST_SNAPSHOT" };
}
export interface WhatsAppAdSetup {
  id: string; phoneNumberId: string; adName: string; businessName: string; prefill: string; flowId: string | null;
  revision: number; clientRequestKey: string; createdAt: string; updatedAt: string;
  numberAvailable: boolean; flowAvailable: boolean; warnings: string[];
}
export interface WhatsAppAdSetupList { items: WhatsAppAdSetup[]; nextCursor: string | null }
export interface WhatsAppAdReportRow {
  key: string; label: string; adSourceId: string | null; adHeadline: string | null; adSourceType: string | null; adSourceUrl: string | null;
  conversations: number; uniqueContacts: number; businessReplied: number; latestCustomerResponse: number;
  wonContacts: number | null; cost: null; firstSeen: string; lastSeen: string;
}
export interface WhatsAppAdReport {
  from: string; to: string; timeZone: string; groupBy: "AD" | "DAY" | "PLATFORM";
  attribution: "CONVERSATION_FIRST_SNAPSHOT"; totalConversations: number; totalUniqueContacts: number;
  rows: WhatsAppAdReportRow[]; capabilities: { platformBreakdown: false; spend: false; wonContacts: boolean }; note: string;
}
export interface WhatsAppAdFilters { from: string; to: string; wabaNumberId: string; groupBy: WhatsAppAdReport["groupBy"] }
export type WhatsAppAdQuery = { from: string; to: string; timeZone: string; groupBy: WhatsAppAdReport["groupBy"]; wabaNumberId?: string };

/** No automatic auth replay of a setup mutation or a changed browser account. */
export async function whatsappAdsRequest<T>(method: "get" | "post" | "patch", path: string, session: BrowserSessionSnapshot, body?: unknown, signal?: AbortSignal): Promise<T> {
  const token = await getBrowserAccessToken(false, session);
  assertBrowserSessionCurrent(session);
  if (!token) throw new ApiClientError("UNAUTHORIZED", 401, "Sign in again before opening WhatsApp ads.");
  const options = { auth: false, cache: "no-store" as const, signal, headers: { Authorization: `Bearer ${token}` } };
  const data = method === "get" ? await api.get<T>(`${WHATSAPP_ADS_PATH}${path}`, options)
    : method === "post" ? await api.post<T>(`${WHATSAPP_ADS_PATH}${path}`, body, options)
      : await api.patch<T>(`${WHATSAPP_ADS_PATH}${path}`, body, options);
  assertBrowserSessionCurrent(session);
  return data;
}

export async function whatsappAdsCsv(query: WhatsAppAdQuery, session: BrowserSessionSnapshot, signal: AbortSignal): Promise<Blob> {
  const token = await getBrowserAccessToken(false, session);
  assertBrowserSessionCurrent(session);
  if (!token) throw new ApiClientError("UNAUTHORIZED", 401, "Sign in again before exporting WhatsApp ad results.");
  const response = await fetch(`${API_BASE}${WHATSAPP_ADS_PATH}/results.csv?${new URLSearchParams(query)}`, {
    headers: { Authorization: `Bearer ${token}` }, cache: "no-store", signal,
  });
  assertBrowserSessionCurrent(session);
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { error?: { message?: string } } | null;
    assertBrowserSessionCurrent(session);
    throw new ApiClientError("EXPORT_FAILED", response.status, body?.error?.message ?? "Results could not be exported. Your displayed report is unchanged.");
  }
  const blob = await response.blob();
  assertBrowserSessionCurrent(session);
  return blob;
}

export function localAdDate(value: Date): string {
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
}
export function defaultAdFilters(): WhatsAppAdFilters {
  const to = new Date(); const from = new Date(to.getFullYear(), to.getMonth(), to.getDate() - 29);
  return { from: localAdDate(from), to: localAdDate(to), wabaNumberId: "", groupBy: "AD" };
}
function parseLocalDay(value: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error("Choose both report dates.");
  const [year, month, day] = value.split("-").map(Number);
  const result = new Date(year, month - 1, day);
  if (localAdDate(result) !== value) throw new Error("Choose valid report dates.");
  return result;
}
export function adResultsQuery(filters: WhatsAppAdFilters): WhatsAppAdQuery {
  const from = parseLocalDay(filters.from); const lastDay = parseLocalDay(filters.to);
  const to = new Date(lastDay.getFullYear(), lastDay.getMonth(), lastDay.getDate() + 1);
  const range = to.getTime() - from.getTime();
  if (range <= 0 || range > 366 * 24 * 60 * 60 * 1000) throw new Error("Choose a date range of no more than 366 days, with the end on or after the start.");
  return { from: from.toISOString(), to: to.toISOString(), timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
    groupBy: filters.groupBy, ...(filters.wabaNumberId ? { wabaNumberId: filters.wabaNumberId } : {}) };
}
export function adPhoneTest(number: WhatsAppAdNumber | undefined, message: string): string | null {
  const digits = number?.available ? number.testPhoneNumber : null;
  return digits && /^\d{7,15}$/.test(digits) && message.trim() && message.length <= 300 ? `https://wa.me/${digits}?text=${encodeURIComponent(message)}` : null;
}
export const whatsappAdsError = (cause: unknown, fallback: string) => cause instanceof ApiClientError ? cause.message : cause instanceof Error ? cause.message : fallback;
