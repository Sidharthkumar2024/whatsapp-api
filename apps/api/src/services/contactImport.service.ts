import { prisma } from "@nexaflow/db";

export interface ImportBatch { key: string; label: string; total: number; invalid: number }

/** Adds one chunk's outcome to its import. Chunks of one import share a key. */
export async function recordImportChunk(tenantId: string, userId: string, batch: ImportBatch, outcome: { created: number; skipped: number; error?: string }) {
  const { created, skipped, error } = outcome;
  await prisma.contactImport.upsert({
    where: { tenantId_importKey: { tenantId, importKey: batch.key } },
    create: { tenantId, userId, importKey: batch.key, label: batch.label, total: batch.total, invalid: batch.invalid, created, skipped, error: error ?? null },
    update: { created: { increment: created }, skipped: { increment: skipped }, error: error ?? null },
  });
}

/** Newest imports first. An import that never finished its rows is reported as stopped. */
export async function listContactImports(tenantId: string) {
  const rows = await prisma.contactImport.findMany({ where: { tenantId }, orderBy: { createdAt: "desc" }, take: 100 });
  const ids = [...new Set(rows.flatMap((row) => row.userId ?? []))];
  const users = new Map((await prisma.user.findMany({ where: { tenantId, id: { in: ids } }, select: { id: true, name: true } })).map((user) => [user.id, user.name]));
  return rows.map((row) => {
    const left = Math.max(0, row.total - row.created - row.skipped - row.invalid);
    const running = left > 0 && !row.error && Date.now() - row.updatedAt.getTime() < 2 * 60_000;
    return {
      id: row.id, label: row.label, total: row.total, created: row.created, skipped: row.skipped, invalid: row.invalid, left, error: row.error,
      status: left === 0 ? "DONE" as const : running ? "RUNNING" as const : "STOPPED" as const, by: users.get(row.userId ?? "") ?? null, createdAt: row.createdAt,
    };
  });
}
