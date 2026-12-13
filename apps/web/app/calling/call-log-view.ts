export interface CallRecord {
  id: string;
  direction: string;
  status: string;
  fromNumber: string;
  toNumber: string;
  durationLabel: string;
  aiSummary: string | null;
  transcript?: string | null;
  startedAt: string | null;
  createdAt?: string;
  provider: string | null;
  providerCallId: string | null;
  providerError: string | null;
}

export const ACTIVE_CALL_STATUSES = new Set(["QUEUED", "RINGING", "IN_PROGRESS"]);
export const CALL_STATUSES = ["QUEUED", "RINGING", "IN_PROGRESS", "COMPLETED", "MISSED", "FAILED", "BUSY", "NO_ANSWER", "VOICEMAIL", "CANCELLED"];

export function callDate(call: CallRecord) {
  const raw = call.startedAt ?? call.createdAt;
  if (!raw) return null;
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function filterCalls(calls: CallRecord[], filters: { search: string; status: string; direction: string; dateFrom: string; dateTo: string }) {
  const search = filters.search.trim().toLowerCase();
  return calls.filter(call => {
    if (filters.status && call.status !== filters.status) return false;
    if (filters.direction && call.direction !== filters.direction) return false;
    if (search && ![call.fromNumber, call.toNumber, call.provider, call.providerCallId, call.aiSummary].some(value => value?.toLowerCase().includes(search))) return false;
    if (filters.dateFrom || filters.dateTo) {
      const date = callDate(call);
      if (!date) return false;
      const localDay = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
      if (filters.dateFrom && localDay < filters.dateFrom) return false;
      if (filters.dateTo && localDay > filters.dateTo) return false;
    }
    return true;
  });
}

export function callsCsv(calls: CallRecord[]) {
  // Spreadsheet applications must treat phone numbers and saved text as text,
  // including untrusted summaries beginning with a formula character.
  const cell = (raw: string) => `"${(/^[=+\-@\t\r\n]/.test(raw) ? `'${raw}` : raw).replaceAll('"', '""')}"`;
  return [["Started at", "Direction", "From", "To", "Provider", "Provider call ID", "Status", "Duration", "Recorded summary"],
    ...calls.map(call => [call.startedAt ?? call.createdAt ?? "", call.direction, call.fromNumber, call.toNumber, call.provider ?? "Manual", call.providerCallId ?? "", call.status, call.durationLabel, call.aiSummary ?? ""]),
  ].map(row => row.map(cell).join(",")).join("\r\n");
}
