// Hands an AI command-bar draft (ADR-094) to the editor that opens next:
// kept in this tab's sessionStorage, read once, ignored after 10 minutes or
// if it is for another editor. Nothing goes in the address bar.

export interface AiDraftPayloads {
  template: { name: string; category: "MARKETING" | "UTILITY"; body: string; examples: string[] };
  quick_reply: { shortcut: string; title: string; body: string };
  campaign: { name: string };
}
export type AiDraftTarget = keyof AiDraftPayloads;

const KEY = "nx_ai_draft";
const MAX_AGE_MS = 10 * 60 * 1000;

interface Stored { target: AiDraftTarget; at: number; draft: unknown }

function storage(): Storage | null {
  try { return typeof window === "undefined" ? null : window.sessionStorage; } catch { return null; }
}

export function handOffAiDraft<T extends AiDraftTarget>(target: T, draft: AiDraftPayloads[T], now = Date.now()) {
  try {
    storage()?.setItem(KEY, JSON.stringify({ target, at: now, draft } satisfies Stored));
  } catch {
    // Storage full or blocked: the editor simply opens empty.
  }
}

const str = (value: unknown, max: number) => (typeof value === "string" ? value.slice(0, max) : "");

/** Reads the waiting draft for `target` once. Anything else is left alone. */
export function takeAiDraft<T extends AiDraftTarget>(target: T, now = Date.now()): AiDraftPayloads[T] | null {
  const store = storage();
  let stored: Stored | null = null;
  try {
    const raw = store?.getItem(KEY);
    stored = raw ? (JSON.parse(raw) as Stored) : null;
  } catch {
    stored = null;
  }
  if (!stored || stored.target !== target) return null;
  try { store?.removeItem(KEY); } catch { /* ignore */ }
  if (typeof stored.at !== "number" || now - stored.at > MAX_AGE_MS || now < stored.at) return null;
  const d = (stored.draft ?? {}) as Record<string, unknown>;
  if (target === "template") {
    const examples = Array.isArray(d.examples) ? d.examples.map((e) => str(e, 60)).slice(0, 10) : [];
    const body = str(d.body, 1024);
    if (!body) return null;
    return { name: str(d.name, 60), category: d.category === "UTILITY" ? "UTILITY" : "MARKETING", body, examples } as AiDraftPayloads[T];
  }
  if (target === "quick_reply") {
    const body = str(d.body, 1024);
    if (!body) return null;
    return { shortcut: str(d.shortcut, 31), title: str(d.title, 60), body } as AiDraftPayloads[T];
  }
  const name = str(d.name, 120);
  return (name ? { name } : null) as AiDraftPayloads[T] | null;
}

/** A broadcast message becomes a marketing template: name from its title, variables numbered. */
export function templateFromBroadcast(title: string, message: string): AiDraftPayloads["template"] {
  const name = title.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).join("_").slice(0, 60) || "broadcast_message";
  return { name, category: "MARKETING", body: message, examples: [] };
}
