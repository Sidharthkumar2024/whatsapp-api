import { prisma, type Prisma, type ConversationChannel } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";

// =====================================================================
// Contact groups (Contacts → Groups). Static, named collections of contacts
// for targeting + organization. Membership is a relation-free join
// (ContactGroupMember). Everything is tenant-scoped.
// =====================================================================

export interface ContactGroupPublic {
  id: string;
  name: string;
  description: string | null;
  color: string;
  memberCount: number;
  createdAt: string;
  updatedAt: string;
}

interface GroupRow {
  id: string;
  name: string;
  description: string | null;
  color: string;
  createdAt: Date;
  updatedAt: Date;
}

function toPublic(row: GroupRow, memberCount: number): ContactGroupPublic {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    color: row.color,
    memberCount,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

async function findScoped(tenantId: string, id: string): Promise<GroupRow> {
  const row = await prisma.contactGroup.findFirst({ where: { id, tenantId } });
  if (!row) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Contact group not found.");
  }
  return row;
}

export interface GroupInput {
  name: string;
  description?: string | null;
  color?: string;
}

export async function createGroup(tenantId: string, input: GroupInput): Promise<ContactGroupPublic> {
  const name = input.name.trim();
  const dup = await prisma.contactGroup.findUnique({ where: { tenantId_name: { tenantId, name } } });
  if (dup) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, `A group named "${name}" already exists.`);
  }
  const row = await prisma.contactGroup.create({
    data: {
      tenantId,
      name,
      description: input.description?.trim() || null,
      color: input.color?.trim() || "#64748b",
    },
  });
  return toPublic(row, 0);
}

export async function listGroups(tenantId: string): Promise<ContactGroupPublic[]> {
  const rows = await prisma.contactGroup.findMany({ where: { tenantId }, orderBy: { name: "asc" } });
  return Promise.all(
    rows.map(async (row) => {
      const memberCount = await prisma.contactGroupMember.count({ where: { groupId: row.id } });
      return toPublic(row, memberCount);
    }),
  );
}

export interface UpdateGroupInput {
  name?: string;
  description?: string | null;
  color?: string;
}

export async function updateGroup(
  tenantId: string,
  id: string,
  input: UpdateGroupInput,
): Promise<ContactGroupPublic> {
  const existing = await findScoped(tenantId, id);
  const data: Prisma.ContactGroupUpdateInput = {};
  if (input.description !== undefined) data.description = input.description?.trim() || null;
  if (input.color !== undefined) data.color = input.color.trim() || "#64748b";
  if (input.name !== undefined) {
    const name = input.name.trim();
    if (name !== existing.name) {
      const dup = await prisma.contactGroup.findUnique({ where: { tenantId_name: { tenantId, name } } });
      if (dup && dup.id !== id) {
        throw new ApiError(ErrorCodes.CONFLICT, 409, `A group named "${name}" already exists.`);
      }
      data.name = name;
    }
  }
  const row = await prisma.contactGroup.update({ where: { id }, data });
  const memberCount = await prisma.contactGroupMember.count({ where: { groupId: id } });
  return toPublic(row, memberCount);
}

export async function deleteGroup(tenantId: string, id: string): Promise<void> {
  await findScoped(tenantId, id);
  await prisma.contactGroupMember.deleteMany({ where: { groupId: id } });
  await prisma.contactGroup.delete({ where: { id } });
}

export interface GroupMemberPublic {
  contactId: string;
  name: string;
  phoneNumber: string;
  channel: ConversationChannel;
}

export async function listMembers(tenantId: string, groupId: string): Promise<GroupMemberPublic[]> {
  await findScoped(tenantId, groupId);
  const members = await prisma.contactGroupMember.findMany({
    where: { groupId, tenantId },
    orderBy: { createdAt: "desc" },
  });
  const ids = members.map((m) => m.contactId);
  if (ids.length === 0) return [];
  const contacts = await prisma.contact.findMany({
    where: { tenantId, id: { in: ids } },
    select: { id: true, name: true, phoneNumber: true, channel: true },
  });
  return contacts.map((c) => ({ contactId: c.id, name: c.name, phoneNumber: c.phoneNumber, channel: c.channel }));
}

/** Add contacts (only those that belong to the tenant) to a group; dups ignored. */
export async function addMembers(
  tenantId: string,
  groupId: string,
  contactIds: string[],
): Promise<{ added: number }> {
  await findScoped(tenantId, groupId);
  const valid = await prisma.contact.findMany({
    where: { tenantId, id: { in: contactIds } },
    select: { id: true },
  });
  if (valid.length === 0) return { added: 0 };
  const result = await prisma.contactGroupMember.createMany({
    data: valid.map((c) => ({ tenantId, groupId, contactId: c.id })),
    skipDuplicates: true,
  });
  return { added: result.count };
}

export async function removeMember(
  tenantId: string,
  groupId: string,
  contactId: string,
): Promise<void> {
  await findScoped(tenantId, groupId);
  await prisma.contactGroupMember.deleteMany({ where: { groupId, contactId, tenantId } });
}
