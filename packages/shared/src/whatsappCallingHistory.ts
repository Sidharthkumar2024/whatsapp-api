/** Read-only WhatsApp call history. This never initiates or accepts a call. */
export interface WhatsAppHistoryNumber { id: string; label: string; phone?: string | null }
export interface WhatsAppHistoryCall {
  id: string;
  direction?: string;
  numberId: string | null;
  conversationId: string | null;
  caller: string;
  status: string;
  createdAt: string;
  connectedAt: string | null;
  endedAt: string | null;
  durationSeconds: number | null;
  endReason: string | null;
  agent: { id: string; name: string } | null;
  number: WhatsAppHistoryNumber | null;
}
export interface WhatsAppHistoryResponse {
  calls: WhatsAppHistoryCall[];
  numbers: WhatsAppHistoryNumber[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}
export const WHATSAPP_HISTORY_STATUSES = [
  { value: "", label: "All statuses" },
  { value: "ANSWERED", label: "Answered" },
  { value: "MISSED", label: "Missed" },
  { value: "DECLINED", label: "Declined" },
  { value: "FAILED", label: "Failed" },
] as const;
export type WhatsAppHistoryStatus = typeof WHATSAPP_HISTORY_STATUSES[number]["value"];
export interface WhatsAppHistoryFilters { numberId: string; status: WhatsAppHistoryStatus; from: string; to: string }

function localDay(value: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) throw new Error("Use a valid date in YYYY-MM-DD format.");
  const year = Number(match[1]), month = Number(match[2]) - 1, day = Number(match[3]);
  const result = new Date(0);
  result.setFullYear(year, month, day);
  result.setHours(0, 0, 0, 0);
  if (year < 1 || result.getFullYear() !== year || result.getMonth() !== month || result.getDate() !== day) throw new Error("Choose a valid calendar date.");
  return result;
}

/** Inclusive calendar inputs, converted in the device's timezone. DST days may be23/25 hours. */
export function whatsAppHistoryDateBounds(from: string, to: string): { from?: string; to?: string } {
  const first = from ? localDay(from) : undefined, last = to ? localDay(to) : undefined;
  if (first && last && first > last) throw new Error("The end date must be on or after the start date.");
  if (last) last.setDate(last.getDate() + 1);
  return { ...(first ? { from: first.toISOString() } : {}), ...(last ? { to: last.toISOString() } : {}) };
}

export function whatsAppHistoryQuery(filters: WhatsAppHistoryFilters, page = 1, pageSize = 25): string {
  const bounds = whatsAppHistoryDateBounds(filters.from, filters.to);
  return Object.entries({ numberId: filters.numberId, status: filters.status, ...bounds, page: String(page), pageSize: String(pageSize) })
    .filter(([, value]) => Boolean(value)).map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value!)}`).join("&");
}

export function whatsAppHistoryStatus(call: Pick<WhatsAppHistoryCall, "status" | "connectedAt" | "endReason" | "direction">): string {
  if (call.endReason === "termination_unconfirmed") return "End unconfirmed";
  if (call.status === "ENDED" && call.connectedAt) return "Answered";
  if (call.direction === "OUTBOUND" && call.status === "MISSED") return "No answer";
  return ({ DIALING: "Calling", CONNECTED: "On call", RINGING: "Ringing", CLAIMED: "Claimed", PRE_ACCEPTING: "Preparing audio", PRE_ACCEPTED: "Audio prepared", ACCEPTING: "Connecting", ENDING: "End confirmation pending", ENDED: "Ended", MISSED: "Missed", REJECTED: "Declined", FAILED: "Failed" } as Record<string, string>)[call.status] ?? call.status.replace(/_/g, " ");
}

export function whatsAppHistoryTone(call: Pick<WhatsAppHistoryCall, "status" | "endReason">): "success" | "warning" | "danger" | "neutral" | "info" {
  if (call.endReason === "termination_unconfirmed" || call.status === "ENDING" || call.status === "MISSED") return "warning";
  if (call.status === "FAILED") return "danger";
  if (["CONNECTED", "ENDED"].includes(call.status)) return "success";
  if (["DIALING", "RINGING", "CLAIMED", "PRE_ACCEPTING", "PRE_ACCEPTED", "ACCEPTING"].includes(call.status)) return "info";
  return "neutral";
}

export function whatsAppHistoryDuration(seconds: number | null): string {
  if (seconds === null || !Number.isSafeInteger(seconds) || seconds < 0) return "—";
  const hours = Math.floor(seconds / 3600), minutes = Math.floor(seconds % 3600 / 60), remaining = seconds % 60;
  return hours ? `${hours}:${String(minutes).padStart(2, "0")}:${String(remaining).padStart(2, "0")}` : `${minutes}:${String(remaining).padStart(2, "0")}`;
}
