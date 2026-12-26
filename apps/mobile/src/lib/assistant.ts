export interface AssistantItem { name: string; phoneNumber?: string; detail: string; href: string }
export interface AssistantAnswer {
  intent: string; reply: string;
  groups: { title: string; total: number; items: AssistantItem[] }[];
  metrics: { label: string; value: number }[];
  chart: { title: string; rows: { label: string; href: string; values: { label: string; value: number }[] }[] } | null;
  next: string[];
}

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);
const rows = (value: unknown): Row[] => Array.isArray(value) ? value.filter(isRow) : [];
const text = (value: unknown): string => typeof value === "string" ? value : "";
const figure = (value: unknown): number => typeof value === "number" && Number.isFinite(value) ? value : 0;

/** Reads the server's answer. An older server sends no figures, bars or next questions. */
export function parseAssistantAnswer(value: unknown): AssistantAnswer | null {
  if (!isRow(value) || !text(value.reply)) return null;
  return {
    intent: text(value.intent), reply: text(value.reply),
    groups: rows(value.groups).map((group) => ({
      title: text(group.title), total: figure(group.total),
      items: rows(group.items).map((item) => ({ name: text(item.name), detail: text(item.detail), href: text(item.href), ...(text(item.phoneNumber) ? { phoneNumber: text(item.phoneNumber) } : {}) })),
    })),
    metrics: rows(value.metrics).map((item) => ({ label: text(item.label), value: figure(item.value) })),
    chart: isRow(value.chart) ? { title: text(value.chart.title), rows: rows(value.chart.rows).map((row) => ({ label: text(row.label), href: text(row.href), values: rows(row.values).map((item) => ({ label: text(item.label), value: figure(item.value) })) })) } : null,
    next: Array.isArray(value.next) ? value.next.filter((item): item is string => typeof item === "string" && item.length > 1) : [],
  };
}

/** The chat to open, when the answer points at one. */
export function assistantConversationId(href: string): string | null {
  const id = /[?&]conversation=([^&#]+)/.exec(href)?.[1];
  try { return id && /^[\w-]+$/.test(decodeURIComponent(id)) ? decodeURIComponent(id) : null; } catch { return null; }
}

/** A number the phone can dial. Hidden numbers and usernames are not dialled. */
export function assistantDial(phoneNumber: string | undefined): string | null {
  const digits = (phoneNumber ?? "").replace(/[\s()-]/g, "");
  return /^\+?\d{7,15}$/.test(digits) ? digits : null;
}
