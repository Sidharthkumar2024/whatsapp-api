import { ApiClientError, api, assertBrowserSessionCurrent, getBrowserAccessToken, type BrowserSessionSnapshot } from "./api";

export interface TelegramCapabilities {
  enabled: boolean; reason?: string | null; canManage: boolean; canReply: boolean; canDisconnect: boolean; canCancel: boolean;
  text: boolean; media: boolean; groups: boolean; channels: boolean; scheduling: boolean;
}
export interface TelegramConnection {
  id: string; botId: string; username: string | null; displayName: string | null;
  status: "SETUP_PENDING" | "ACTIVE" | "ERROR" | "DISCONNECTED";
  revision: number; credentialRevision: number; lastCheckedAt: string | null; lastInboundAt: string | null;
  lastError: string | null; createdAt: string; updatedAt: string;
}
export interface TelegramConnections {
  connections: TelegramConnection[]; canManage: boolean; canReply: boolean; canDisconnect: boolean; canCancel: boolean;
  capabilities: Pick<TelegramCapabilities, "text" | "media" | "groups" | "channels" | "scheduling">;
}
export interface TelegramDestination {
  id: string; connectionId: string; chatId: string; title: string | null; type: string; status: string;
  revision: number; conversationId: string | null; lastObservedAt: string;
  connection: { status: TelegramConnection["status"]; displayName: string | null }; canSend: boolean;
}
export interface TelegramOutbound {
  id: string; connectionId: string; destinationId: string; conversationId: string; source: string;
  body: string; scheduledAt: string | null; status: "DRAFT" | "SCHEDULED" | "SENDING" | "SENT" | "FAILED" | "UNKNOWN" | "CANCELLED";
  revision: number; attempts: number; nextAttemptAt: string | null; providerMessageId: string | null;
  failureReason: string | null; createdAt: string; sentAt: string | null; updatedAt: string;
}

/** Mutations are never replayed under a refreshed or replacement account. */
export async function telegramRequest<T>(method: "get" | "post" | "patch", path: string, session: BrowserSessionSnapshot, body?: unknown, signal?: AbortSignal): Promise<T> {
  const token = await getBrowserAccessToken(false, session);
  assertBrowserSessionCurrent(session);
  if (!token) throw new ApiClientError("UNAUTHORIZED", 401, "Sign in again before opening Telegram.");
  const options = { auth: false, cache: "no-store" as const, signal, headers: { Authorization: `Bearer ${token}` } };
  const url = `/api/v1/telegram${path}`;
  const data = method === "get" ? await api.get<T>(url, options) : method === "post" ? await api.post<T>(url, body, options) : await api.patch<T>(url, body, options);
  assertBrowserSessionCurrent(session);
  return data;
}
export const telegramError = (cause: unknown, fallback: string) => cause instanceof ApiClientError ? cause.message : fallback;
export function telegramLocalDay(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
export function telegramLocalTime(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  return `${telegramLocalDay(date)}T${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}
export function telegramSchedule(value: string): string {
  const date = new Date(value);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value) || !Number.isFinite(+date) || telegramLocalTime(date.toISOString()) !== value || +date <= Date.now() || +date > Date.now() + 365 * 86400000)
    throw new Error("Choose a valid future time within one year in your browser’s time zone.");
  return date.toISOString();
}
export function telegramHistoryQuery(fromDay: string, toDay: string): string {
  const parse = (day: string) => {
    const date = new Date(`${day}T00:00`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(+date) || telegramLocalDay(date) !== day) throw new Error("Choose valid history dates.");
    return date;
  };
  const from = parse(fromDay), last = parse(toDay), to = new Date(last.getFullYear(), last.getMonth(), last.getDate() + 1);
  if (+to <= +from || +to - +from > 93 * 86400000) throw new Error("Choose history dates covering no more than 93 days.");
  return new URLSearchParams({ from: from.toISOString(), to: to.toISOString() }).toString();
}
export const telegramStatus = (status: TelegramOutbound["status"]) => ({ DRAFT: "Draft", SCHEDULED: "Queued", SENDING: "Sending", SENT: "Accepted by Telegram", FAILED: "Failed", UNKNOWN: "Outcome uncertain", CANCELLED: "Cancelled" })[status];
