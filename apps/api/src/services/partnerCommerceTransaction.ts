import { prisma, Prisma } from "@nexaflow/db";

export async function partnerCommerceTransaction<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try { return await prisma.$transaction(fn, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }); }
    catch (error) {
      const retryable = error instanceof Prisma.PrismaClientKnownRequestError && (error.code === "P2034" ||
        error.code === "P2010" && ["40001", "40P01"].includes(String(error.meta?.code)));
      if (attempt >= 2 || !retryable) throw error;
    }
  }
}
