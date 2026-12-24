/**
 * Quick replies v2: a reply is up to 5 messages sent in order — text, photo,
 * video, document, audio, reply buttons, list, contact card, location or location request —
 * with {{name}} {{first_name}} {{phone}} {{agent_name}} filled in. A reply
 * can be limited to some WhatsApp numbers and is either put in the composer
 * to edit (EDIT) or sent as is (SEND). CSV import/export uses one row per
 * message.
 */
import { z } from "zod";
import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import {
  sendConversationInteractive, sendConversationLocation, sendConversationReply,
} from "./conversationSend.service";

const https = z.string().trim().url().max(2000).refine((u) => /^https:\/\//i.test(u), "Use an https link.");

export const stepSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("text"), text: z.string().trim().min(1).max(4096) }),
  z.object({ type: z.enum(["image", "video", "document", "audio"]), url: https, caption: z.string().trim().max(1024).optional() }),
  z.object({
    type: z.literal("buttons"), text: z.string().trim().min(1).max(1024),
    buttons: z.array(z.string().trim().min(1).max(20)).min(1).max(3),
    header: z.string().trim().max(60).optional(), footer: z.string().trim().max(60).optional(),
  }),
  z.object({
    type: z.literal("list"), text: z.string().trim().min(1).max(1024), buttonLabel: z.string().trim().min(1).max(20),
    rows: z.array(z.object({ title: z.string().trim().min(1).max(24), description: z.string().trim().max(72).optional() })).min(1).max(10),
  }),
  z.object({ type: z.literal("contact"), name: z.string().trim().min(1).max(100), phone: z.string().trim().regex(/^\+?[0-9 ()-]{6,20}$/) }),
  z.object({
    type: z.literal("location"), latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180),
    name: z.string().trim().max(100).optional(), address: z.string().trim().max(200).optional(),
  }),
  z.object({ type: z.enum(["location_request", "phone_request"]), text: z.string().trim().min(1).max(1024) }),
]);
export const stepsSchema = z.array(stepSchema).min(1).max(5);
export type Step = z.infer<typeof stepSchema>;

/** Steps for a reply, built from the older text fields when steps aren't set. */
export function stepsOf(reply: { steps: unknown; body: string; additionalMessages: string[] }): Step[] {
  const parsed = stepsSchema.safeParse(reply.steps);
  if (parsed.success) return parsed.data;
  return [reply.body, ...reply.additionalMessages].filter((t) => t.trim()).map((text) => ({ type: "text" as const, text }));
}

/** Mirrors text steps into body/additionalMessages for older screens and search. */
export function legacyFields(steps: Step[], title: string) {
  const texts = steps.map((s) => ("text" in s ? s.text : "caption" in s && s.caption ? s.caption : "")).filter(Boolean);
  return { body: (texts[0] ?? title).slice(0, 1024), additionalMessages: texts.slice(1, 5).map((t) => t.slice(0, 1024)) };
}

export interface VarContext { name?: string | null; phone?: string | null; agentName?: string | null }

export function fillVars(text: string, ctx: VarContext): string {
  const name = ctx.name?.trim() && ctx.name !== ctx.phone ? ctx.name.trim() : "";
  const values: Record<string, string> = {
    name, first_name: name.split(/\s+/)[0] ?? "", phone: ctx.phone?.trim() ?? "", agent_name: ctx.agentName?.trim() ?? "",
  };
  return text.replace(/\{\{\s*(name|first_name|phone|agent_name)\s*\}\}/g, (_t, k: string) => values[k] || "");
}

/** Pure: a step with variables filled in. */
export function renderStep(step: Step, ctx: VarContext): Step {
  switch (step.type) {
    case "text": case "location_request": case "phone_request": return { ...step, text: fillVars(step.text, ctx) };
    case "image": case "video": case "document": case "audio": return { ...step, caption: step.caption ? fillVars(step.caption, ctx) : undefined };
    case "buttons": return { ...step, text: fillVars(step.text, ctx) };
    case "list": return { ...step, text: fillVars(step.text, ctx) };
    default: return step;
  }
}

/** Sends a reply's steps in order on a conversation; stops at the first failure. */
/**
 * Counts one use of a quick reply (shown on the Quick replies screen).
 * Scoped by tenant; a failed count never fails the send it follows.
 */
export async function recordQuickReplyUse(tenantId: string, replyId: string): Promise<boolean> {
  try {
    const { count } = await prisma.cannedReply.updateMany({
      where: { id: replyId, tenantId },
      data: { useCount: { increment: 1 }, lastUsedAt: new Date() },
    });
    return count > 0;
  } catch {
    return false;
  }
}

export async function sendQuickReply(args: {
  tenantId: string; replyId: string; conversationId: string; actorUserId: string; actorName?: string | null;
  scope: Record<string, unknown>;
}) {
  const [reply, conversation] = await Promise.all([
    prisma.cannedReply.findFirst({ where: { id: args.replyId, tenantId: args.tenantId } }),
    prisma.conversation.findFirst({
      where: { id: args.conversationId, tenantId: args.tenantId, ...args.scope },
      select: { id: true, wabaNumberId: true, contact: { select: { name: true, phoneNumber: true } } },
    }),
  ]);
  if (!reply) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Quick reply not found.");
  if (!conversation) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Conversation not found.");
  if (reply.wabaNumberIds.length) {
    const numberId = conversation.wabaNumberId
      ?? (await prisma.wabaNumber.findFirst({ where: { tenantId: args.tenantId, isPrimary: true }, select: { id: true } }))?.id;
    if (!numberId || !reply.wabaNumberIds.includes(numberId)) {
      throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "This quick reply isn't available on this WhatsApp number.");
    }
  }
  const ctx: VarContext = { name: conversation.contact.name, phone: conversation.contact.phoneNumber, agentName: args.actorName };
  const base = { tenantId: args.tenantId, conversationId: conversation.id, actorUserId: args.actorUserId, isHumanInboxReply: true };
  const sent: string[] = [];
  for (const raw of stepsOf(reply)) {
    const step = renderStep(raw, ctx);
    try {
      if (step.type === "text") sent.push((await sendConversationReply({ ...base, body: step.text })).message.id);
      else if ("url" in step) {
        sent.push((await sendConversationReply({ ...base, body: step.caption ?? "", mediaUrl: step.url, mediaType: step.type })).message.id);
      } else if (step.type === "buttons") {
        sent.push((await sendConversationInteractive({ ...base, message: { kind: "buttons", body: step.text, buttons: step.buttons, header: step.header, footer: step.footer } })).message.id);
      } else if (step.type === "list") {
        sent.push((await sendConversationInteractive({ ...base, message: { kind: "list", body: step.text, buttonLabel: step.buttonLabel, rows: step.rows } })).message.id);
      } else if (step.type === "contact") {
        sent.push((await sendConversationInteractive({ ...base, message: { kind: "contact", name: step.name, phone: step.phone } })).message.id);
      } else if (step.type === "location") {
        sent.push((await sendConversationLocation({ ...base, latitude: step.latitude, longitude: step.longitude, name: step.name, address: step.address })).message.id);
      } else if (step.type === "location_request" || step.type === "phone_request") {
        sent.push((await sendConversationInteractive({ ...base, message: { kind: step.type, body: step.text } })).message.id);
      }
    } catch (err) {
      if (sent.length) await recordQuickReplyUse(args.tenantId, reply.id);
      return { sent: sent.length, total: stepsOf(reply).length, error: err instanceof Error ? err.message : "Send failed", messageIds: sent };
    }
  }
  if (sent.length) await recordQuickReplyUse(args.tenantId, reply.id);
  return { sent: sent.length, total: sent.length, error: null as string | null, messageIds: sent };
}

// ---------------------------------------------------------------------------
// CSV
// ---------------------------------------------------------------------------

export const CSV_COLUMNS = [
  "shortcut", "title", "step", "mode", "numbers", "type", "text", "url",
  "buttons", "list_button", "list_rows", "contact_name", "contact_phone", "latitude", "longitude",
  "buttons_header", "buttons_footer", "location_address",
] as const;

const cell = (v: unknown) => {
  const s = String(v ?? "");
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s; // no formula injection
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

export function toCsv(replies: Array<{ shortcut: string; title: string; mode: string; wabaNumberIds: string[]; steps: unknown; body: string; additionalMessages: string[] }>, numberPhone: Map<string, string>) {
  const lines = [CSV_COLUMNS.join(",")];
  for (const r of replies) {
    const numbers = r.wabaNumberIds.length ? r.wabaNumberIds.map((id) => numberPhone.get(id) ?? id).join(" ") : "all";
    stepsOf(r).forEach((s, i) => {
      const row: Record<(typeof CSV_COLUMNS)[number], unknown> = {
        shortcut: r.shortcut, title: r.title, step: i + 1, mode: r.mode === "SEND" ? "send" : "edit", numbers, type: s.type,
        text: "text" in s ? s.text : "caption" in s ? s.caption ?? "" : s.type === "location" ? s.name ?? "" : "",
        url: "url" in s ? s.url : "", buttons: s.type === "buttons" ? s.buttons.join(" | ") : "",
        list_button: s.type === "list" ? s.buttonLabel : "",
        list_rows: s.type === "list" ? s.rows.map((x) => (x.description ? `${x.title} - ${x.description}` : x.title)).join(" | ") : "",
        contact_name: s.type === "contact" ? s.name : "", contact_phone: s.type === "contact" ? s.phone : "",
        latitude: s.type === "location" ? s.latitude : "", longitude: s.type === "location" ? s.longitude : "",
        buttons_header: s.type === "buttons" ? s.header : "", buttons_footer: s.type === "buttons" ? s.footer : "",
        location_address: s.type === "location" ? s.address : "",
      };
      lines.push(CSV_COLUMNS.map((c) => cell(row[c])).join(","));
    });
  }
  return lines.join("\n");
}

function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(cur); cur = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cur); cur = "";
      if (row.some((c) => c.trim())) rows.push(row);
      row = [];
    } else cur += ch;
  }
  row.push(cur);
  if (row.some((c) => c.trim())) rows.push(row);
  return rows;
}

export interface ImportedReply { shortcut: string; title: string; mode: "EDIT" | "SEND"; numbers: string[] | "all"; steps: Step[] }

/** Pure: CSV → replies, or the problems by line. Rows sharing a shortcut become one reply, ordered by step. */
export function parseQuickReplyCsv(text: string): { replies: ImportedReply[]; errors: Array<{ line: number; message: string }> } {
  const rows = parseCsvRows(text.replace(/^\uFEFF/, ""));
  const errors: Array<{ line: number; message: string }> = [];
  if (!rows.length) return { replies: [], errors: [{ line: 1, message: "The file is empty." }] };
  const header = rows[0].map((h) => h.trim().toLowerCase());
  const col = (name: string) => header.indexOf(name);
  for (const need of ["shortcut", "type"]) if (col(need) < 0) errors.push({ line: 1, message: `Missing the “${need}” column.` });
  if (errors.length) return { replies: [], errors };
  // Export guards cells that start with = + - @ with a leading '. Undo that here.
  const get = (r: string[], name: string) => (col(name) >= 0 ? (r[col(name)] ?? "").trim().replace(/^'(?=[=+\-@])/, "") : "");
  const groups = new Map<string, { title: string; mode: string; numbers: string; steps: Array<{ order: number; step: Step }> }>();
  rows.slice(1).forEach((r, idx) => {
    const line = idx + 2;
    const shortcut = get(r, "shortcut").toLowerCase();
    if (!/^\/[a-z0-9_-]{1,39}$/.test(shortcut)) { errors.push({ line, message: "Shortcut must start with / and use lowercase letters, digits, _ or -." }); return; }
    const type = get(r, "type").toLowerCase() || "text";
    const text = get(r, "text");
    const draft: Record<string, unknown> = { type };
    if (type === "text" || type === "location_request" || type === "phone_request") draft.text = text;
    else if (["image", "video", "document", "audio"].includes(type)) { draft.url = get(r, "url"); if (text) draft.caption = text; }
    else if (type === "buttons") {
      draft.text = text;
      draft.buttons = get(r, "buttons").split("|").map((b) => b.trim()).filter(Boolean);
      draft.header = get(r, "buttons_header") || undefined;
      draft.footer = get(r, "buttons_footer") || undefined;
    }
    else if (type === "list") {
      draft.text = text; draft.buttonLabel = get(r, "list_button") || "Choose";
      draft.rows = get(r, "list_rows").split("|").map((x) => x.trim()).filter(Boolean).map((x) => {
        const [title, ...rest] = x.split(" - ");
        return rest.length ? { title: title.trim(), description: rest.join(" - ").trim() } : { title: title.trim() };
      });
    } else if (type === "contact") { draft.name = get(r, "contact_name"); draft.phone = get(r, "contact_phone"); }
    else if (type === "location") {
      draft.latitude = Number(get(r, "latitude")); draft.longitude = Number(get(r, "longitude"));
      if (text) draft.name = text;
      draft.address = get(r, "location_address") || undefined;
    }
    const parsed = stepSchema.safeParse(draft);
    if (!parsed.success) { errors.push({ line, message: `${type}: ${parsed.error.issues[0]?.message ?? "invalid"}` }); return; }
    const g = groups.get(shortcut) ?? { title: get(r, "title") || shortcut.slice(1), mode: get(r, "mode"), numbers: get(r, "numbers"), steps: [] };
    g.steps.push({ order: Number(get(r, "step")) || g.steps.length + 1, step: parsed.data });
    groups.set(shortcut, g);
  });
  const replies: ImportedReply[] = [];
  for (const [shortcut, g] of groups) {
    if (g.steps.length > 5) { errors.push({ line: 0, message: `${shortcut}: a reply can have at most 5 messages.` }); continue; }
    replies.push({
      shortcut, title: g.title.slice(0, 80), mode: /^send/i.test(g.mode) ? "SEND" : "EDIT",
      numbers: !g.numbers || /^all$/i.test(g.numbers) ? "all" : g.numbers.split(/\s+/).filter(Boolean),
      steps: g.steps.sort((a, b) => a.order - b.order).map((s) => s.step),
    });
  }
  return { replies, errors };
}
