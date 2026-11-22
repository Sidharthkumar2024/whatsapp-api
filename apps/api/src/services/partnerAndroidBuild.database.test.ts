import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@nexaflow/db";
import { processPartnerAndroidBuildOnce } from "./partnerAndroidBuild.worker";

vi.mock("./partnerAndroidFirebase.service", () => ({
  provisionPartnerAndroidFirebase: vi.fn(async () => JSON.stringify({ client: "test-only" })),
}));

const suite = process.env.PARTNER_ANDROID_DATABASE_TEST === "1" ? describe : describe.skip;
const tenants: string[] = [];
let directory = "";
const bytes = Buffer.alloc(4096, 0x44);
Buffer.from([0x50, 0x4b, 0x03, 0x04]).copy(bytes);
const sha256 = createHash("sha256").update(bytes).digest("hex");

suite("Partner Android artifact delivery with PostgreSQL", () => {
  beforeAll(async () => {
    const database = new URL(process.env.DATABASE_URL!);
    if (!["localhost", "127.0.0.1"].includes(database.hostname) ||
        !database.pathname.startsWith("/nexaflow_commerce_partner_apk")) {
      throw new Error("Use a disposable local partner APK database for this suite.");
    }
    for (const override of [process.env.DATABASE_URL_POOLED, process.env.DATABASE_URL_READ]) {
      if (override && new URL(override).origin + new URL(override).pathname !== database.origin + database.pathname) {
        throw new Error("Database overrides must target the same disposable database.");
      }
    }
    directory = await mkdtemp(join(tmpdir(), "partner-android-database-"));
  });

  afterEach(() => vi.unstubAllGlobals());

  afterAll(async () => {
    if (tenants.length) {
      await prisma.notification.deleteMany({ where: { tenantId: { in: tenants } } });
      await prisma.user.deleteMany({ where: { tenantId: { in: tenants } } });
      await prisma.tenant.deleteMany({ where: { id: { in: tenants } } });
    }
    if (directory) await rm(directory, { recursive: true, force: true });
    await prisma.$disconnect();
  });

  async function fixture() {
    const key = randomUUID();
    const tenant = await prisma.tenant.create({ data: { name: "Branded Android Test", type: "WHITE_LABEL" } });
    tenants.push(tenant.id);
    const owner = await prisma.user.create({ data: {
      tenantId: tenant.id, email: `${key}@example.test`, name: "Partner Android Test", password: "fixture",
      status: "ACTIVE", role: "WHITE_LABEL_ADMIN",
    } });
    const domain = await prisma.domain.create({ data: {
      tenantId: tenant.id, domain: `app-${key}.example.test`, portalType: "CUSTOMER",
      status: "LIVE", dnsStatus: "TXT_VERIFIED", sslStatus: "ACTIVE", verificationToken: key,
      cnameHost: "app", cnameValue: "test.example.test", txtHost: "_verify", txtValue: key,
    } });
    const order = await prisma.partnerAndroidOrder.create({ data: {
      tenantId: tenant.id, status: "PAID", createdByUserId: owner.id, paidAt: new Date(),
      idempotencyKey: key, gatewayCredentialId: "fixture", amountPaise: 3500000, subtotalPaise: 3500000, taxPaise: 0,
      brandDomainId: domain.id, brandDomain: domain.domain, expiresAt: new Date(),
    } });
    const build = await prisma.partnerAndroidBuild.create({ data: {
      tenantId: tenant.id, orderId: order.id, brandDomainId: domain.id, brandDomain: domain.domain,
    } });
    return { owner, build, domain };
  }

  function runnerFixture(hash = sha256) {
    const runner = vi.fn(async (_url, options: RequestInit) => {
      const { manifest } = JSON.parse(String(options.body));
      return new Response(Uint8Array.from(bytes), { headers: {
        "Content-Type": "application/vnd.android.package-archive", "Content-Length": String(bytes.length),
        "X-APK-SHA256": hash, "X-APK-Signer-SHA256": "a".repeat(64),
        "X-Android-Package": manifest.packageName, "X-Android-Version-Code": String(manifest.versionCode),
      } });
    });
    vi.stubGlobal("fetch", runner);
    return runner;
  }

  function buildConfig() {
    return {
      runnerOrigin: "http://127.0.0.1:7837", runnerToken: "internal-fixture", artifactDir: directory,
      apiOrigin: "https://api.example.test",
      provisioner: { project_id: "fixture", client_email: "example@fixture.test", private_key: "fixture-server-key" },
    };
  }

  it("claims a paid build once, publishes verified bytes, and records one partner notification", async () => {
    const { build, owner } = await fixture();
    const runner = runnerFixture();
    await Promise.all([processPartnerAndroidBuildOnce(buildConfig()), processPartnerAndroidBuildOnce(buildConfig())]);
    const published = await prisma.partnerAndroidBuild.findUniqueOrThrow({ where: { id: build.id } });
    expect(published).toMatchObject({ status: "PUBLISHED", artifactBytes: bytes.length, artifactSha256: sha256, attempts: 1 });
    expect(await readFile(join(directory, published.artifactFile!))).toEqual(bytes);
    expect(await prisma.notification.count({ where: { userId: owner.id, type: "PARTNER_ANDROID_PUBLISHED" } })).toBe(1);
    expect(runner).toHaveBeenCalledTimes(1);
    expect(String(runner.mock.calls[0][1].body)).not.toContain("fixture-server-key");
  });

  it("keeps a damaged artifact private and schedules a retry on the original paid request", async () => {
    const { build, owner } = await fixture();
    const existingFiles = await readdir(directory);
    runnerFixture("b".repeat(64));
    await processPartnerAndroidBuildOnce(buildConfig());
    const queued = await prisma.partnerAndroidBuild.findUniqueOrThrow({ where: { id: build.id } });
    expect(queued).toMatchObject({ status: "QUEUED", artifactFile: null, attempts: 1, orderId: build.orderId });
    expect(queued.nextAttemptAt.getTime()).toBeGreaterThan(Date.now());
    expect(await readdir(directory)).toEqual(existingFiles);
    expect(await prisma.notification.count({ where: { userId: owner.id } })).toBe(0);
  });
});
