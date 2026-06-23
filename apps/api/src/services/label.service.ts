import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";

// =====================================================================
// Labels (Settings → Labels). First-class label definitions with a color.
// Conversations reference labels by name (Conversation.labels String[]), so
// label CRUD never mutates conversation data. isValidColor + toLabelPublic
// are pure + unit-tested.
// =====================================================================

const HEX = /^#([A-Fa-f0-9]{6}|[A-Fa-f0-9]{3})$/;

/** Pure: accept #RGB or #RRGGBB. */
export function isValidColor(color: string): boolean {
  return HEX.test(color);
}

export interface LabelPublic {
  id: string;
  name: string;
  color: string;
  description: string | null;
  usageCount: number;
  createdAt: string;
  updatedAt: string;
}

interface LabelRow {
  id: string;
  name: string;
  color: string;
  description: string | null;
  createdAt: Date;
  updatedAt: Date;
}

/** Pure: project a label row + usage count to the public shape. */
export function toLabelPublic(row: LabelRow, usageCount: number): LabelPublic {
  return {
    id: row.id,
    name: row.name,
    color: row.color,
    description: row.description,
    usageCount,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export interface LabelInput {
  name: string;
  color?: string;
  description?: string | null;
}

function assertColor(color: string | undefined): void {
  if (color !== undefined && !isValidColor(color)) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Invalid color. Use a hex value like #64748b.",
    );
  }
}

export async function createLabel(tenantId: string, input: LabelInput): Promise<LabelPublic> {
  assertColor(input.color);
  const name = input.name.trim();
  const dup = await prisma.label.findUnique({ where: { tenantId_name: { tenantId, name } } });
  if (dup) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, `A label named "${name}" already exists.`);
  }
  const row = await prisma.label.create({
    data: {
      tenantId,
      name,
      color: input.color ?? "#64748b",
      description: input.description?.trim() || null,
    },
  });
  return toLabelPublic(row, 0);
}

export async function listLabels(tenantId: string): Promise<LabelPublic[]> {
  const rows = await prisma.label.findMany({ where: { tenantId }, orderBy: { name: "asc" } });
  // Usage = conversations currently tagged with the label name. Labels are few
  // per tenant, so per-label counts are fine.
  const counts = await Promise.all(
    rows.map((r) =>
      prisma.conversation.count({ where: { tenantId, labels: { has: r.name } } }),
    ),
  );
  return rows.map((r, i) => toLabelPublic(r, counts[i]));
}

async function findScoped(tenantId: string, id: string): Promise<LabelRow> {
  const row = await prisma.label.findFirst({ where: { id, tenantId } });
  if (!row) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Label not found.");
  }
  return row;
}

export async function updateLabel(
  tenantId: string,
  id: string,
  input: Partial<LabelInput>,
): Promise<LabelPublic> {
  const existing = await findScoped(tenantId, id);
  assertColor(input.color);
  const data: { name?: string; color?: string; description?: string | null } = {};
  if (input.color !== undefined) data.color = input.color;
  if (input.description !== undefined) data.description = input.description?.trim() || null;
  if (input.name !== undefined) {
    const name = input.name.trim();
    if (name !== existing.name) {
      const dup = await prisma.label.findUnique({ where: { tenantId_name: { tenantId, name } } });
      if (dup && dup.id !== id) {
        throw new ApiError(ErrorCodes.CONFLICT, 409, `A label named "${name}" already exists.`);
      }
      data.name = name;
    }
  }
  const row = await prisma.label.update({ where: { id }, data });
  return toLabelPublic(row, 0);
}

export async function deleteLabel(tenantId: string, id: string): Promise<void> {
  await findScoped(tenantId, id);
  await prisma.label.delete({ where: { id } });
}
