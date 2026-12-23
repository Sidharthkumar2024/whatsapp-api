import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@nexaflow/db";
import { listContactImports, recordImportChunk } from "./contactImport.service";

// Needs a local Postgres with the current schema: LEAD_SOURCE_TEST_DATABASE_URL = DATABASE_URL.
const configured = process.env.LEAD_SOURCE_TEST_DATABASE_URL;
const tenantId = `import-${randomUUID()}`; const other = `${tenantId}-b`;

(configured ? describe : describe.skip)("contact import history on Postgres", () => {
  beforeAll(async () => {
    if (!["127.0.0.1", "localhost"].includes(new URL(configured!).hostname) || process.env.DATABASE_URL !== configured) throw new Error("Use a local test database.");
    await prisma.tenant.createMany({ data: [tenantId, other].map((id) => ({ id, name: "Import test", type: "DIRECT" as const })) });
  });
  afterAll(async () => { await prisma.tenant.deleteMany({ where: { id: { in: [tenantId, other] } } }); await prisma.$disconnect(); });

  it("adds up the chunks of one file, per account", async () => {
    const batch = { key: randomUUID(), label: "leads.csv", total: 1010, invalid: 10 };
    await recordImportChunk(tenantId, "u", batch, { created: 480, skipped: 20 });
    expect((await listContactImports(tenantId))[0]).toMatchObject({ created: 480, left: 500, status: "RUNNING" });
    await recordImportChunk(tenantId, "u", batch, { created: 0, skipped: 0, error: "Contact limit reached." });
    expect((await listContactImports(tenantId))[0]).toMatchObject({ status: "STOPPED", error: "Contact limit reached.", left: 500 });
    await recordImportChunk(tenantId, "u", batch, { created: 500, skipped: 0 });
    expect(await listContactImports(tenantId)).toEqual([expect.objectContaining({ status: "DONE", created: 980, skipped: 20, invalid: 10, error: null })]);
    await recordImportChunk(other, "u", batch, { created: 1, skipped: 0 });
    expect((await listContactImports(tenantId))[0].created).toBe(980);
  });
});
