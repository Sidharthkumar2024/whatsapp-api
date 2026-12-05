import { Prisma, prisma } from "@nexaflow/db";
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
  parentId: string | null;
  usageCount: number;
  createdAt: string;
  updatedAt: string;
}

interface LabelRow {
  id: string;
  name: string;
  color: string;
  description: string | null;
  parentId?: string | null;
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
    parentId: row.parentId ?? null,
    usageCount,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export interface LabelInput {
  name: string;
  color?: string;
  description?: string | null;
  parentId?: string | null;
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

async function writeLabel<T>(work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  try {
    // Concurrent parent changes must see a single consistent hierarchy.
    return await prisma.$transaction(work, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2002") throw new ApiError(ErrorCodes.CONFLICT, 409, "A label with that name already exists.");
      if (error.code === "P2034" || error.code === "P2003") {
        throw new ApiError(ErrorCodes.CONFLICT, 409, "The labels changed. Refresh and try again.");
      }
    }
    throw error;
  }
}

async function assertParent(tx: Prisma.TransactionClient, tenantId: string, parentId: string, childId?: string) {
  if (childId === parentId) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "A label cannot be its own parent.");
  const parent = await tx.label.findFirst({ where: { tenantId, id: parentId }, select: { parentId: true } });
  if (!parent || parent.parentId) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Choose a parent label from this workspace with no parent of its own.");
  if (childId && await tx.label.count({ where: { tenantId, parentId: childId } }) > 0) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Move this label’s sublabels before assigning it a parent.");
  }
}

export async function createLabel(tenantId: string, input: LabelInput): Promise<LabelPublic> {
  assertColor(input.color);
  const name = input.name.trim();
  return writeLabel(async (tx) => {
    const duplicate = await tx.label.findUnique({ where: { tenantId_name: { tenantId, name } } });
    if (duplicate) throw new ApiError(ErrorCodes.CONFLICT, 409, `A label named "${name}" already exists.`);
    if (input.parentId) await assertParent(tx, tenantId, input.parentId);
    const row = await tx.label.create({
      data: { tenantId, name, color: input.color ?? "#64748b", description: input.description?.trim() || null, parentId: input.parentId ?? null },
    });
    return toLabelPublic(row, 0);
  });
}

export async function listLabels(tenantId: string, scope: Prisma.ConversationWhereInput = {}): Promise<LabelPublic[]> {
  const rows = await prisma.label.findMany({ where: { tenantId }, orderBy: { name: "asc" } });
  // Usage = conversations currently tagged with the label name. Labels are few
  // per tenant, so per-label counts are fine.
  const counts = await Promise.all(
    rows.map((r) =>
      prisma.conversation.count({ where: { ...scope, tenantId, labels: { has: r.name } } }),
    ),
  );
  return rows.map((r, i) => toLabelPublic(r, counts[i]));
}

async function findScoped(tx: Prisma.TransactionClient, tenantId: string, id: string) {
  const row = await tx.label.findFirst({ where: { id, tenantId } });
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
  assertColor(input.color);
  return writeLabel(async (tx) => {
    const existing = await findScoped(tx, tenantId, id);
    const data: Prisma.LabelUncheckedUpdateInput = {};
    if (input.color !== undefined) data.color = input.color;
    if (input.description !== undefined) data.description = input.description?.trim() || null;
    if (input.name !== undefined && input.name.trim() !== existing.name) {
      const name = input.name.trim();
      const duplicate = await tx.label.findUnique({ where: { tenantId_name: { tenantId, name } } });
      if (duplicate) throw new ApiError(ErrorCodes.CONFLICT, 409, `A label named "${name}" already exists.`);
      data.name = name;
    }
    if (input.parentId !== undefined) {
      if (input.parentId) await assertParent(tx, tenantId, input.parentId, id);
      data.parentId = input.parentId;
    }
    const row = await tx.label.update({ where: { id, tenantId }, data });
    return toLabelPublic(row, 0);
  });
}

export async function deleteLabel(tenantId: string, id: string): Promise<void> {
  await writeLabel(async (tx) => {
    await findScoped(tx, tenantId, id);
    await tx.label.updateMany({ where: { tenantId, parentId: id }, data: { parentId: null } });
    await tx.label.delete({ where: { id, tenantId } });
  });
}
