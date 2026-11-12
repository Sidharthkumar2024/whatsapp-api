/**
 * Validation for the ASK_QUESTION step. Pure functions so the rules can be
 * tested without a database or WhatsApp.
 */

export type AnswerKind = "text" | "number" | "email" | "phone" | "date" | "choice";

export const ANSWER_KINDS: readonly AnswerKind[] = ["text", "number", "email", "phone", "date", "choice"];

export interface AnswerRules {
  kind: AnswerKind;
  minLength?: number;
  maxLength?: number;
  min?: number;
  max?: number;
  /** Allowed answers for `choice`. A reply may also be the option's number (1-based). */
  options?: string[];
}

export type AnswerResult = { ok: true; value: string } | { ok: false; reason: string };

export const MAX_RETRIES = 5;

/** Steps that wait for a reply and validate it (handled in askResume.ts). */
export const ASK_STEP_TYPES = new Set(["ASK_QUESTION", "ASK_LOCATION"]);

/** Every step that waits for the customer's reply and decides its own outputs. */
export const REPLY_STEP_TYPES = new Set([...ASK_STEP_TYPES, "BOOK_APPOINTMENT"]);

export function readAnswerRules(config: Record<string, unknown>): AnswerRules {
  const kind = ANSWER_KINDS.includes(config.answerType as AnswerKind) ? (config.answerType as AnswerKind) : "text";
  const num = (key: string) => {
    const value = Number(config[key]);
    return config[key] === undefined || config[key] === "" || !Number.isFinite(value) ? undefined : value;
  };
  const options = Array.isArray(config.options)
    ? config.options.map((option) => String(option ?? "").trim()).filter(Boolean).slice(0, 20)
    : undefined;
  return { kind, minLength: num("minLength"), maxLength: num("maxLength"), min: num("min"), max: num("max"), options };
}

function pad(n: number) {
  return String(n).padStart(2, "0");
}

/** Accepts YYYY-MM-DD or DD/MM/YYYY (also with - or .). Returns ISO YYYY-MM-DD or null. */
export function parseDate(input: string): string | null {
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(input);
  const dmy = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(input);
  const [y, m, d] = iso ? [+iso[1], +iso[2], +iso[3]] : dmy ? [+dmy[3], +dmy[2], +dmy[1]] : [0, 0, 0];
  if (!y) return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

export function validateAnswer(raw: string, rules: AnswerRules): AnswerResult {
  const text = raw.trim();
  if (!text) return { ok: false, reason: "empty" };
  switch (rules.kind) {
    case "text": {
      if (rules.minLength !== undefined && text.length < rules.minLength) return { ok: false, reason: "too_short" };
      if (rules.maxLength !== undefined && text.length > rules.maxLength) return { ok: false, reason: "too_long" };
      return { ok: true, value: text.slice(0, 1000) };
    }
    case "number": {
      const normalized = text.replace(/[,\s₹$]/g, "");
      if (!/^-?\d+(\.\d+)?$/.test(normalized)) return { ok: false, reason: "not_a_number" };
      const value = Number(normalized);
      if (rules.min !== undefined && value < rules.min) return { ok: false, reason: "too_small" };
      if (rules.max !== undefined && value > rules.max) return { ok: false, reason: "too_large" };
      return { ok: true, value: String(value) };
    }
    case "email":
      return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(text) && text.length <= 254
        ? { ok: true, value: text.toLowerCase() }
        : { ok: false, reason: "not_an_email" };
    case "phone": {
      const digits = text.replace(/[^\d]/g, "");
      if (digits.length < 7 || digits.length > 15) return { ok: false, reason: "not_a_phone" };
      return { ok: true, value: `${text.trim().startsWith("+") ? "+" : ""}${digits}` };
    }
    case "date": {
      const iso = parseDate(text);
      return iso ? { ok: true, value: iso } : { ok: false, reason: "not_a_date" };
    }
    case "choice": {
      const options = rules.options ?? [];
      const byIndex = /^\d{1,2}$/.test(text) ? options[Number(text) - 1] : undefined;
      const match = byIndex ?? options.find((option) => option.toLowerCase() === text.toLowerCase());
      return match ? { ok: true, value: match } : { ok: false, reason: "not_an_option" };
    }
  }
}
