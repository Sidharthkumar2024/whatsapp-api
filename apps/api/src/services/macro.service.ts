import { prisma, type Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";

// =====================================================================
// Macros (Settings → Macros). A named, ordered list of actions an agent can
// apply to a conversation in one click. validateActions is pure + tested;
// running a macro against a conversation is a later slice.
// =====================================================================

export const MACRO_ACTION_TYPES = [
  "ASSIGN_AGENT",
  "ASSIGN_TEAM",
  "ADD_LABEL",
  "REMOVE_LABEL",
  "SEND_MESSAGE",
  "ADD_PRIVATE_NOTE",
  "RESOLVE",
  "SNOOZE",
  "REOPEN",
  "CREATE_TASK",
] as const;
export type MacroActionType = (typeof MACRO_ACTION_TYPES)[number];

export interface MacroAction {
  type: MacroActionType;
  value: string;
}

const MAX_ACTIONS = 25;

/** Pure: validate + normalize a macro's action list. Throws on bad input. */
export function validateActions(raw: unknown): MacroAction[] {
  if (!Array.isArray(raw)) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "actions must be an array.");
  }
  const out: MacroAction[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const type = String((item as { type?: unknown }).type ?? "").toUpperCase();
    if (!MACRO_ACTION_TYPES.includes(type as MacroActionType)) {
      throw new ApiError(
        ErrorCodes.BAD_REQUEST,
        400,
        `Invalid action type "${type}". Allowed: ${MACRO_ACTION_TYPES.join(", ")}.`,
      );
    }
    const rawValue = (item as { value?: unknown }).value;
    const value = typeof rawValue === "string" ? rawValue.trim().slice(0, 2000) : "";
    out.push({ type: type as MacroActionType, value });
    if (out.length >= MAX_ACTIONS) break;
  }
  if (out.length === 0) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "A macro needs at least one action.");
  }
  return out;
}

export interface MacroPublic {
  id: string;
  name: string;
  description: string | null;
  actions: MacroAction[];
  createdAt: string;
  updatedAt: string;
}

interface MacroRow {
  id: string;
  name: string;
  description: string | null;
  actions: unknown;
  createdAt: Date;
  updatedAt: Date;
}

export function toPublic(row: MacroRow): MacroPublic {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    actions: Array.isArray(row.actions) ? (row.actions as MacroAction[]) : [],
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export interface MacroInput {
  name: string;
  description?: string | null;
  actions: unknown;
}

export async function createMacro(tenantId: string, input: MacroInput): Promise<MacroPublic> {
  const name = input.name.trim();
  const actions = validateActions(input.actions);
  const dup = await prisma.macro.findUnique({ where: { tenantId_name: { tenantId, name } } });
  if (dup) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, `A macro named "${name}" already exists.`);
  }
  const row = await prisma.macro.create({
    data: {
      tenantId,
      name,
      description: input.description?.trim() || null,
      actions: actions as unknown as Prisma.InputJsonValue,
    },
  });
  return toPublic(row);
}

export async function listMacros(tenantId: string): Promise<MacroPublic[]> {
  const rows = await prisma.macro.findMany({ where: { tenantId }, orderBy: { name: "asc" } });
  return rows.map(toPublic);
}

async function findScoped(tenantId: string, id: string): Promise<MacroRow> {
  const row = await prisma.macro.findFirst({ where: { id, tenantId } });
  if (!row) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Macro not found.");
  }
  return row;
}

export async function getMacro(tenantId: string, id: string): Promise<MacroPublic> {
  return toPublic(await findScoped(tenantId, id));
}

export interface UpdateMacroInput {
  name?: string;
  description?: string | null;
  actions?: unknown;
}

export async function updateMacro(
  tenantId: string,
  id: string,
  input: UpdateMacroInput,
): Promise<MacroPublic> {
  const existing = await findScoped(tenantId, id);
  const data: Prisma.MacroUpdateInput = {};
  if (input.description !== undefined) data.description = input.description?.trim() || null;
  if (input.actions !== undefined) {
    data.actions = validateActions(input.actions) as unknown as Prisma.InputJsonValue;
  }
  if (input.name !== undefined) {
    const name = input.name.trim();
    if (name !== existing.name) {
      const dup = await prisma.macro.findUnique({ where: { tenantId_name: { tenantId, name } } });
      if (dup && dup.id !== id) {
        throw new ApiError(ErrorCodes.CONFLICT, 409, `A macro named "${name}" already exists.`);
      }
      data.name = name;
    }
  }
  const row = await prisma.macro.update({ where: { id }, data });
  return toPublic(row);
}

export async function deleteMacro(tenantId: string, id: string): Promise<void> {
  await findScoped(tenantId, id);
  await prisma.macro.delete({ where: { id } });
}
