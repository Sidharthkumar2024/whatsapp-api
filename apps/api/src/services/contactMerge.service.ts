import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";

// =====================================================================
// Contact identity merge (T-043). Links a person's alias contacts
// (captured on different channels — WhatsApp, Instagram, Facebook,
// webchat) to one primary profile. Additive + reversible: no rows are
// moved or deleted, an alias just carries mergedIntoId. Merged aliases
// are hidden from the main contact list (see contacts.routes) and shown
// under the primary; unlinking clears the pointer.
// =====================================================================

interface LinkedContactView {
  id: string;
  name: string;
  phoneNumber: string;
  email: string | null;
  channel: string;
  isPrimary: boolean;
}

async function ownedOrThrow(tenantId: string, id: string) {
  const c = await prisma.contact.findFirst({
    where: { id, tenantId },
    select: { id: true, mergedIntoId: true },
  });
  if (!c) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Contact not found.");
  return c;
}

/** Resolve a contact to its identity root (following mergedIntoId chains). */
export async function resolvePrimaryId(
  tenantId: string,
  id: string,
): Promise<string> {
  let current = await ownedOrThrow(tenantId, id);
  const seen = new Set<string>([current.id]);
  while (current.mergedIntoId) {
    if (seen.has(current.mergedIntoId)) break; // defensive: cycle guard
    const parent = await prisma.contact.findFirst({
      where: { id: current.mergedIntoId, tenantId },
      select: { id: true, mergedIntoId: true },
    });
    if (!parent) break;
    seen.add(parent.id);
    current = parent;
  }
  return current.id;
}

/**
 * Merge `aliasId` into `primaryId`: the alias (and any contacts already
 * merged into it) point at the primary's root. Both must be the same tenant
 * and distinct.
 */
export async function mergeContacts(
  tenantId: string,
  primaryId: string,
  aliasId: string,
): Promise<{ primaryId: string; movedAliases: number }> {
  if (primaryId === aliasId) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Cannot merge a contact into itself.");
  }
  await ownedOrThrow(tenantId, aliasId);
  // Always attach to the primary's identity root so chains stay flat.
  const rootId = await resolvePrimaryId(tenantId, primaryId);
  if (rootId === aliasId) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "That would merge the primary into its own alias.",
    );
  }

  // Re-point the alias + anything already merged into it onto the root.
  const res = await prisma.contact.updateMany({
    where: {
      tenantId,
      OR: [{ id: aliasId }, { mergedIntoId: aliasId }],
    },
    data: { mergedIntoId: rootId },
  });
  return { primaryId: rootId, movedAliases: res.count };
}

/** Detach a contact from its primary — it becomes standalone again. */
export async function unmergeContact(tenantId: string, aliasId: string): Promise<void> {
  const c = await ownedOrThrow(tenantId, aliasId);
  if (!c.mergedIntoId) return;
  await prisma.contact.update({
    where: { id: c.id },
    data: { mergedIntoId: null },
  });
}

/**
 * The full identity group for a contact: the primary + every alias, each
 * tagged with its channel. `contactId` may be any member of the group.
 */
export async function getIdentityGroup(
  tenantId: string,
  contactId: string,
): Promise<LinkedContactView[]> {
  const rootId = await resolvePrimaryId(tenantId, contactId);
  const members = await prisma.contact.findMany({
    where: { tenantId, OR: [{ id: rootId }, { mergedIntoId: rootId }] },
    select: { id: true, name: true, phoneNumber: true, email: true, channel: true },
    orderBy: { createdAt: "asc" },
  });
  return members.map((m) => ({
    id: m.id,
    name: m.name,
    phoneNumber: m.phoneNumber,
    email: m.email,
    channel: m.channel,
    isPrimary: m.id === rootId,
  }));
}
