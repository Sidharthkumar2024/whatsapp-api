import { Prisma, prismaRead as prisma } from "@nexaflow/db";

// Every customer's WhatsApp number in one list, worst first (ADR-131). Reads
// what the regular health sync already stored; it never calls Meta.

const PAGE = 50;
const HEALTHY_STATUSES = ["CONNECTED", "ACTIVE", "APPROVED", "VERIFIED"];
const connected = { status: "ACTIVE", tenant: { status: { not: "DELETED" as const } } } satisfies Prisma.WabaNumberWhereInput;
const attention: Prisma.WabaNumberWhereInput = {
  OR: [{ qualityRating: { in: ["RED", "YELLOW", "LOW", "MEDIUM"] } }, { AND: [{ accountStatus: { not: null } }, { accountStatus: { notIn: HEALTHY_STATUSES } }] }],
};

export async function getAdminNumberHealth({ onlyAttention, query, page }: { onlyAttention: boolean; query: string; page: number }, now = new Date()) {
  const search: Prisma.WabaNumberWhereInput = query
    ? { OR: [{ tenant: { name: { contains: query, mode: "insensitive" } } }, { displayPhoneNumber: { contains: query } }, { label: { contains: query, mode: "insensitive" } }] }
    : {};
  const where: Prisma.WabaNumberWhereInput = { AND: [connected, search, ...(onlyAttention ? [attention] : [])] };
  const [total, needAttention, matching, rows] = await Promise.all([
    prisma.wabaNumber.count({ where: connected }),
    prisma.wabaNumber.count({ where: { AND: [connected, attention] } }),
    prisma.wabaNumber.count({ where }),
    prisma.wabaNumber.findMany({
      where, orderBy: [{ updatedAt: "desc" }, { id: "asc" }], skip: page * PAGE, take: PAGE,
      select: {
        id: true, displayPhoneNumber: true, label: true, qualityRating: true, messagingLimitTier: true, accountStatus: true, updatedAt: true,
        tenant: { select: { id: true, name: true, parentTenant: { select: { name: true } } } },
      },
    }),
  ]);
  if (!rows.length) return { total, needAttention, matching, pageSize: PAGE, rows: [] };

  const week = new Date(now.getTime() - 7 * 86_400_000), month = new Date(now.getTime() - 30 * 86_400_000);
  const tenantIds = [...new Set(rows.map((row) => row.tenant.id))];
  const [sends, templates] = await Promise.all([
    prisma.$queryRaw<Array<{ id: string; sent: bigint; failed: bigint }>>(Prisma.sql`
      SELECT c."wabaNumberId" AS id, COUNT(*) AS sent, COUNT(*) FILTER (WHERE m."status" = 'FAILED') AS failed
      FROM "Message" m JOIN "Conversation" c ON c."id" = m."conversationId"
      WHERE c."tenantId" IN (${Prisma.join(tenantIds)}) AND c."wabaNumberId" IN (${Prisma.join(rows.map((row) => row.id))})
        AND m."direction" = 'OUTBOUND' AND m."createdAt" >= ${week}
      GROUP BY c."wabaNumberId"`),
    prisma.whatsAppTemplate.groupBy({
      by: ["tenantId", "status"], where: { tenantId: { in: tenantIds }, status: { in: ["APPROVED", "REJECTED"] }, updatedAt: { gte: month } }, _count: { _all: true },
    }),
  ]);
  const sendsById = new Map(sends.map((row) => [row.id, row]));
  const templateCount = (tenantId: string, status: string) => templates.find((row) => row.tenantId === tenantId && row.status === status)?._count._all ?? 0;
  return {
    total, needAttention, matching, pageSize: PAGE,
    rows: rows.map(({ tenant, updatedAt, ...number }) => {
      const reasons: string[] = [];
      if (["RED", "LOW"].includes(number.qualityRating ?? "")) reasons.push("Low quality rating");
      if (["YELLOW", "MEDIUM"].includes(number.qualityRating ?? "")) reasons.push("Medium quality rating");
      if (number.accountStatus && !HEALTHY_STATUSES.includes(number.accountStatus)) reasons.push("Not fully connected at Meta");
      return {
        ...number, updatedAt, reasons, tenantId: tenant.id, tenantName: tenant.name, partnerName: tenant.parentTenant?.name ?? null,
        sent7d: Number(sendsById.get(number.id)?.sent ?? 0), failed7d: Number(sendsById.get(number.id)?.failed ?? 0),
        templatesApproved30d: templateCount(tenant.id, "APPROVED"), templatesRejected30d: templateCount(tenant.id, "REJECTED"),
      };
    }),
  };
}
