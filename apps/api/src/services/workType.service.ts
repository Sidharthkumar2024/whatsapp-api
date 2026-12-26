// Kinds of team work (ADR-173). A business starts with four it can rename,
// give to a team or remove.
import { prisma } from "@nexaflow/db";

const STARTERS = [
  { name: "Bug or problem", dueHours: 24 },
  { name: "Customer support", dueHours: 8 },
  { name: "Billing", dueHours: 24 },
  { name: "Sales follow-up", dueHours: 24 },
];

export async function ensureWorkTypes(tenantId: string) {
  const list = () => prisma.workType.findMany({
    where: { tenantId }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], include: { team: { select: { id: true, name: true } } },
  });
  const rows = await list();
  if (rows.length) return rows;
  await prisma.workType.createMany({ data: STARTERS.map((row, sortOrder) => ({ tenantId, ...row, sortOrder })), skipDuplicates: true });
  return list();
}
