import { prisma, type Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { slugify } from "./helpCenter.service";

// =====================================================================
// Custom attributes (Settings → Custom Attributes). Tenant-defined fields
// for conversations or contacts. normalizeOptions + the validators are pure
// and unit-tested; everything else is tenant-scoped Prisma access.
// =====================================================================

export const ATTRIBUTE_TYPES = ["TEXT", "NUMBER", "LINK", "DATE", "LIST", "CHECKBOX"] as const;
export type AttributeType = (typeof ATTRIBUTE_TYPES)[number];

export const APPLIES_TO = ["CONVERSATION", "CONTACT"] as const;
export type AppliesTo = (typeof APPLIES_TO)[number];

/** Pure: trim, drop blanks, dedupe (case-insensitive), cap to 50. Empty unless LIST. */
export function normalizeOptions(type: string, raw: unknown): string[] {
  if (type !== "LIST" || !Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const v of raw) {
    if (typeof v !== "string") continue;
    const t = v.trim();
    if (!t) continue;
    const k = t.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(t);
    if (out.length >= 50) break;
  }
  return out;
}

function validateType(type: string | undefined): AttributeType {
  const t = (type ?? "TEXT").toUpperCase();
  if (!ATTRIBUTE_TYPES.includes(t as AttributeType)) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      `Invalid type. Allowed: ${ATTRIBUTE_TYPES.join(", ")}.`,
    );
  }
  return t as AttributeType;
}

function validateAppliesTo(value: string): AppliesTo {
  const v = value.toUpperCase();
  if (!APPLIES_TO.includes(v as AppliesTo)) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      `Invalid appliesTo. Allowed: ${APPLIES_TO.join(", ")}.`,
    );
  }
  return v as AppliesTo;
}

export interface CustomAttributePublic {
  id: string;
  appliesTo: AppliesTo;
  key: string;
  label: string;
  type: AttributeType;
  description: string | null;
  options: string[];
  createdAt: string;
  updatedAt: string;
}

interface AttributeRow {
  id: string;
  appliesTo: string;
  key: string;
  label: string;
  type: string;
  description: string | null;
  options: string[];
  createdAt: Date;
  updatedAt: Date;
}

export function toPublic(a: AttributeRow): CustomAttributePublic {
  return {
    id: a.id,
    appliesTo: a.appliesTo as AppliesTo,
    key: a.key,
    label: a.label,
    type: a.type as AttributeType,
    description: a.description,
    options: a.options,
    createdAt: a.createdAt.toISOString(),
    updatedAt: a.updatedAt.toISOString(),
  };
}

export interface CreateAttributeInput {
  appliesTo: string;
  label: string;
  type?: string;
  key?: string;
  description?: string | null;
  options?: unknown;
}

export async function createAttribute(
  tenantId: string,
  input: CreateAttributeInput,
): Promise<CustomAttributePublic> {
  const appliesTo = validateAppliesTo(input.appliesTo);
  const type = validateType(input.type);
  const label = input.label.trim();
  const key = slugify(input.key || label).replace(/-/g, "_");
  const dup = await prisma.customAttribute.findUnique({
    where: { tenantId_appliesTo_key: { tenantId, appliesTo, key } },
  });
  if (dup) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, `An attribute "${key}" already exists for ${appliesTo}.`);
  }
  const row = await prisma.customAttribute.create({
    data: {
      tenantId,
      appliesTo,
      key,
      label,
      type,
      description: input.description?.trim() || null,
      options: normalizeOptions(type, input.options),
    },
  });
  return toPublic(row);
}

export async function listAttributes(
  tenantId: string,
  appliesTo?: string,
): Promise<CustomAttributePublic[]> {
  const where: Prisma.CustomAttributeWhereInput = { tenantId };
  if (appliesTo) where.appliesTo = validateAppliesTo(appliesTo);
  const rows = await prisma.customAttribute.findMany({
    where,
    orderBy: [{ appliesTo: "asc" }, { label: "asc" }],
  });
  return rows.map(toPublic);
}

async function findScoped(tenantId: string, id: string): Promise<AttributeRow> {
  const row = await prisma.customAttribute.findFirst({ where: { id, tenantId } });
  if (!row) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Custom attribute not found.");
  }
  return row;
}

export interface UpdateAttributeInput {
  label?: string;
  type?: string;
  description?: string | null;
  options?: unknown;
}

export async function updateAttribute(
  tenantId: string,
  id: string,
  input: UpdateAttributeInput,
): Promise<CustomAttributePublic> {
  const existing = await findScoped(tenantId, id);
  const data: Prisma.CustomAttributeUpdateInput = {};
  if (input.label !== undefined) data.label = input.label.trim();
  if (input.description !== undefined) data.description = input.description?.trim() || null;
  const nextType = input.type !== undefined ? validateType(input.type) : (existing.type as AttributeType);
  if (input.type !== undefined) data.type = nextType;
  // Options only apply to LIST; re-normalise against the effective type.
  if (input.options !== undefined || input.type !== undefined) {
    data.options = normalizeOptions(
      nextType,
      input.options !== undefined ? input.options : existing.options,
    );
  }
  const row = await prisma.customAttribute.update({ where: { id }, data });
  return toPublic(row);
}

export async function deleteAttribute(tenantId: string, id: string): Promise<void> {
  await findScoped(tenantId, id);
  await prisma.customAttribute.delete({ where: { id } });
}
