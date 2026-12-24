import { prisma, type PlatformAnnouncement } from "@nexaflow/db";
import { ApiError, ErrorCodes, UserRole } from "@nexaflow/shared";

export const ANNOUNCEMENT_AUDIENCES = ["EVERYONE", "DIRECT_CUSTOMERS", "PARTNERS"] as const;
export const ANNOUNCEMENT_TONES = ["INFO", "IMPORTANT"] as const;

export interface AnnouncementInput {
  title: string; body: string; audience: (typeof ANNOUNCEMENT_AUDIENCES)[number]; tone: (typeof ANNOUNCEMENT_TONES)[number];
  /** Null shows it at once. */
  startsAt: Date | null; endsAt: Date | null;
}

/** What one signed-in person should see now. */
export async function currentAnnouncements(tenantId: string, role: UserRole, now = new Date()) {
  const audiences = ["EVERYONE"];
  if (role === UserRole.WHITE_LABEL_ADMIN) audiences.push("PARTNERS");
  else {
    // A white-label partner's customers do not know this platform by name.
    const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { parentTenantId: true } });
    if (tenant && !tenant.parentTenantId) audiences.push("DIRECT_CUSTOMERS");
  }
  return prisma.platformAnnouncement.findMany({
    where: { audience: { in: audiences }, startsAt: { lte: now }, OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
    orderBy: [{ startsAt: "desc" }, { id: "desc" }], take: 3,
    select: { id: true, title: true, body: true, tone: true, updatedAt: true },
  });
}

export function listAnnouncements() {
  return prisma.platformAnnouncement.findMany({ orderBy: [{ startsAt: "desc" }, { id: "desc" }], take: 100 });
}

function schedule(input: AnnouncementInput, now: Date, startedAt?: Date) {
  const startsAt = input.startsAt ?? startedAt ?? now;
  if (input.endsAt && (input.endsAt <= startsAt || input.endsAt <= now)) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "The end must be after the start and in the future.");
  return { ...input, startsAt };
}

export function createAnnouncement(input: AnnouncementInput, userId: string, now = new Date()): Promise<PlatformAnnouncement> {
  return prisma.platformAnnouncement.create({ data: { ...schedule(input, now), createdByUserId: userId } });
}

async function existing(id: string) {
  const row = await prisma.platformAnnouncement.findUnique({ where: { id } });
  if (!row) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Announcement not found.");
  return row;
}

export async function updateAnnouncement(id: string, input: AnnouncementInput, now = new Date()) {
  const before = await existing(id);
  const after = await prisma.platformAnnouncement.update({ where: { id }, data: schedule(input, now, before.startsAt <= now ? before.startsAt : undefined) });
  return { before, after };
}

export async function deleteAnnouncement(id: string) {
  const before = await existing(id);
  await prisma.platformAnnouncement.delete({ where: { id } });
  return before;
}
