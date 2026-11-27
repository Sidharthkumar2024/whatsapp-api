import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";

// =====================================================================
// AI Call Assistant — configured voice agents that answer calls. This is the
// config layer (the 5-step wizard: identity, intelligence, tools, voice,
// recording); live placement via telephony + Gemini/ElevenLabs is a later slice.
// normalize* helpers are pure + unit-tested.
// =====================================================================

export const ASSISTANT_STATUSES = ["DRAFT", "LIVE", "PAUSED"] as const;
export const VOICE_PROVIDERS = ["ELEVENLABS", "GEMINI"] as const;
export const ASSISTANT_TOOLS = [
  "BOOK_APPOINTMENT",
  "CHECK_ORDER_STATUS",
  "CAPTURE_LEAD",
  "TRANSFER_TO_HUMAN",
  "ANSWER_FAQ",
] as const;

export type AssistantStatus = (typeof ASSISTANT_STATUSES)[number];

function oneOf(value: unknown, allowed: readonly string[], fallback: string): string {
  const v = String(value ?? "").toUpperCase();
  return allowed.includes(v) ? v : fallback;
}
/** Pure: valid status or DRAFT. */
export function normalizeStatus(v: unknown): string {
  return oneOf(v, ASSISTANT_STATUSES, "DRAFT");
}
/** Pure: valid voice provider or ELEVENLABS. */
export function normalizeProvider(v: unknown): string {
  return oneOf(v, VOICE_PROVIDERS, "ELEVENLABS");
}
/** Pure: keep only known tool keys, deduped. */
export function normalizeTools(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const valid = ASSISTANT_TOOLS as readonly string[];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const v of raw) {
    const t = String(v ?? "").toUpperCase();
    if (valid.includes(t) && !seen.has(t)) {
      seen.add(t);
      out.push(t);
    }
  }
  return out;
}

interface AssistantRow {
  id: string;
  name: string;
  role: string | null;
  greeting: string | null;
  systemPrompt: string | null;
  model: string;
  voiceProvider: string;
  voiceId: string | null;
  tools: string[];
  recordCalls: boolean;
  status: string;
  createdAt: Date;
  updatedAt: Date;
}

function toPublic(row: AssistantRow) {
  return {
    id: row.id,
    name: row.name,
    role: row.role,
    greeting: row.greeting,
    systemPrompt: row.systemPrompt,
    model: row.model,
    voiceProvider: row.voiceProvider,
    voiceId: row.voiceId,
    tools: row.tools,
    recordCalls: row.recordCalls,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listAssistants(tenantId: string) {
  const rows = await prisma.callAssistant.findMany({ where: { tenantId }, orderBy: { updatedAt: "desc" } });
  return rows.map(toPublic);
}

export async function getStats(tenantId: string) {
  // Cast around Prisma's finicky groupBy overloads (stable read-back shape).
  const groupBy = prisma.callAssistant.groupBy as unknown as (args: {
    by: ["status"];
    where: { tenantId: string };
    _count: { _all: true };
  }) => Promise<Array<{ status: string; _count: { _all: number } }>>;
  const rows = await groupBy({ by: ["status"], where: { tenantId }, _count: { _all: true } });
  const by = new Map(rows.map((r) => [r.status, r._count._all]));
  return {
    total: rows.reduce((sum, r) => sum + r._count._all, 0),
    live: by.get("LIVE") ?? 0,
    draft: by.get("DRAFT") ?? 0,
    paused: by.get("PAUSED") ?? 0,
  };
}

async function findScoped(tenantId: string, id: string): Promise<AssistantRow> {
  const row = await prisma.callAssistant.findFirst({ where: { id, tenantId } });
  if (!row) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Call assistant not found.");
  }
  return row;
}

export async function getAssistant(tenantId: string, id: string) {
  return toPublic(await findScoped(tenantId, id));
}

export interface AssistantInput {
  name: string;
  role?: string | null;
  greeting?: string | null;
  systemPrompt?: string | null;
  model?: string | null;
  voiceProvider?: string;
  voiceId?: string | null;
  tools?: unknown;
  recordCalls?: boolean;
  status?: string;
}

function normalizeModel(value: AssistantInput["model"]): string {
  return value === null ? "" : value?.trim() || "gemini-1.5-flash";
}

export async function createAssistant(tenantId: string, input: AssistantInput) {
  const row = await prisma.callAssistant.create({
    data: {
      tenantId,
      name: input.name.trim(),
      role: input.role?.trim() || null,
      greeting: input.greeting?.trim() || null,
      systemPrompt: input.systemPrompt?.trim() || null,
      model: normalizeModel(input.model),
      voiceProvider: normalizeProvider(input.voiceProvider),
      voiceId: input.voiceId?.trim() || null,
      tools: normalizeTools(input.tools),
      recordCalls: input.recordCalls ?? true,
      status: normalizeStatus(input.status),
    },
  });
  return toPublic(row);
}

export async function updateAssistant(tenantId: string, id: string, input: Partial<AssistantInput>) {
  await findScoped(tenantId, id);
  const data: Record<string, unknown> = {};
  if (input.name !== undefined) data.name = input.name.trim();
  if (input.role !== undefined) data.role = input.role?.trim() || null;
  if (input.greeting !== undefined) data.greeting = input.greeting?.trim() || null;
  if (input.systemPrompt !== undefined) data.systemPrompt = input.systemPrompt?.trim() || null;
  if (input.model !== undefined) data.model = normalizeModel(input.model);
  if (input.voiceProvider !== undefined) data.voiceProvider = normalizeProvider(input.voiceProvider);
  if (input.voiceId !== undefined) data.voiceId = input.voiceId?.trim() || null;
  if (input.tools !== undefined) data.tools = normalizeTools(input.tools);
  if (input.recordCalls !== undefined) data.recordCalls = input.recordCalls;
  if (input.status !== undefined) data.status = normalizeStatus(input.status);
  const row = await prisma.callAssistant.update({ where: { id }, data });
  return toPublic(row);
}

export async function setStatus(tenantId: string, id: string, status: string) {
  await findScoped(tenantId, id);
  const row = await prisma.callAssistant.update({
    where: { id },
    data: { status: normalizeStatus(status) },
  });
  return toPublic(row);
}

export async function deleteAssistant(tenantId: string, id: string): Promise<void> {
  await findScoped(tenantId, id);
  await prisma.callAssistant.delete({ where: { id } });
}
