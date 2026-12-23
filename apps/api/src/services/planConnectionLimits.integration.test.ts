import { randomUUID } from "node:crypto";
import { prisma, Prisma } from "@nexaflow/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./channelAvailability.service", () => ({ assertChannelAvailable: vi.fn(async () => undefined) }));
vi.mock("./features.service", () => ({ getTenantFeatures: vi.fn(async () => ({ integrations: true })) }));
vi.mock("../lib/tokenCrypto", () => ({ encryptToken: (value: string) => `fixture:${value}` }));
import { connectAccount, setAccountStatus } from "./social.service";
import { upsertAccount } from "./instagram.service";
import { connectIntegration, updateIntegration } from "./integrations.service";
import { assertIntegrationDispatchAllowed } from "./planIntegrationAccess.service";
import { getConnectorCredential } from "./integrationCredential.service";

describe.skipIf(process.env.NEXAFLOW_PLAN_CONNECTION_DB_TEST !== "1")("plan connections on isolated PostgreSQL", () => {
  const marker = `plan-connection-${randomUUID()}`;
  let tenantId: string;
  let planId: string;
  const ownTenants: string[] = [];
  beforeAll(() => {
    const url = new URL(process.env.DATABASE_URL ?? "");
    if (url.hostname !== "127.0.0.1" || !url.port || !/^\/nexaflow_(?:calling_test_wa|plan_connection_[a-z\d_]+)$/.test(url.pathname)) throw new Error("An isolated plan connection database is required.");
    for (const override of [process.env.DATABASE_URL_POOLED, process.env.DATABASE_URL_READ]) if (override && new URL(override).href !== url.href) throw new Error("All DB overrides must use the same isolated target.");
  });
  beforeEach(async () => {
    vi.stubGlobal("fetch", vi.fn(() => { throw new Error("Real provider calls are forbidden."); }));
    const tenant = await prisma.tenant.create({ data: { name: marker } }); tenantId = tenant.id; ownTenants.push(tenant.id);
    const plan = await prisma.plan.create({ data: { name: "CUSTOM", displayName: marker, priceInPaisa: 12345, billingCycle: "monthly", messageQuota: 100, contactLimit: 100, agentLimit: 1, aiCreditsPerMonth: 0, campaignLimit: 1 } }); planId = plan.id;
    await prisma.subscription.create({ data: { tenantId, planId, currentPeriodStart: new Date(), currentPeriodEnd: new Date("2099-01-01") } });
  });
  afterEach(async () => {
    vi.unstubAllGlobals();
    await prisma.instagramAccount.deleteMany({ where: { tenantId: { in: ownTenants } } });
    await prisma.socialAccount.deleteMany({ where: { tenantId: { in: ownTenants } } });
    await prisma.integration.deleteMany({ where: { tenantId: { in: ownTenants } } });
    await prisma.subscription.deleteMany({ where: { tenantId: { in: ownTenants } } });
    await prisma.tenant.deleteMany({ where: { id: { in: ownTenants }, name: marker } });
    ownTenants.length = 0;
    if (planId) await prisma.plan.deleteMany({ where: { id: planId, displayName: marker } });
  });
  afterAll(async () => prisma.$disconnect());
  const policy = (value: object | null) => prisma.plan.update({ where: { id: planId }, data: { entitlements: value === null ? Prisma.DbNull : value } });
  const social = (id: string, platform: "FACEBOOK" | "INSTAGRAM" = "FACEBOOK") => connectAccount(tenantId, { platform, handle: id, externalId: id });

  it("keeps null policy and prices unchanged", async () => {
    await social("one"); await social("two");
    expect(await prisma.socialAccount.count({ where: { tenantId } })).toBe(2);
    expect(await prisma.plan.findUnique({ where: { id: planId }, select: { priceInPaisa: true } })).toEqual({ priceInPaisa: 12345 });
  });
  it("serializes two new native connections at cap one", async () => {
    await policy({ version: 1, channels: { FACEBOOK: { connectionLimit: 1 } } });
    const outcomes = await Promise.allSettled([social("one"), social("two")]);
    expect(outcomes.filter(item => item.status === "fulfilled")).toHaveLength(1);
    expect(outcomes.find(item => item.status === "rejected")).toMatchObject({ reason: { statusCode: 403 } });
    expect(await prisma.socialAccount.count({ where: { tenantId, status: "CONNECTED" } })).toBe(1);
  });
  it("allows an active identity refresh after a lowered cap but blocks reactivation and new identity", async () => {
    const account = await social("one");
    await policy({ version: 1, channels: { FACEBOOK: { connectionLimit: 0 } } });
    await expect(social("one")).resolves.toMatchObject({ id: account.id });
    await expect(connectAccount(tenantId, { platform: "FACEBOOK", handle: "one", externalId: "changed" })).rejects.toMatchObject({ statusCode: 403 });
    await setAccountStatus(tenantId, account.id, "DISCONNECTED");
    await expect(setAccountStatus(tenantId, account.id, "CONNECTED")).rejects.toMatchObject({ statusCode: 403 });
    expect(await prisma.socialAccount.findUnique({ where: { id: account.id } })).toMatchObject({ status: "DISCONNECTED", externalId: "one" });
  });
  it("counts one Instagram identity across Inbox and publishing views but not two identities", async () => {
    await policy({ version: 1, channels: { INSTAGRAM: { connectionLimit: 1 } } });
    await upsertAccount(tenantId, { igUserId: "111", username: "one" });
    await expect(social("111", "INSTAGRAM")).resolves.toMatchObject({ platform: "INSTAGRAM" });
    await expect(social("222", "INSTAGRAM")).rejects.toMatchObject({ statusCode: 403 });
    const view = await prisma.socialAccount.findFirstOrThrow({ where: { tenantId, platform: "INSTAGRAM" } });
    await setAccountStatus(tenantId, view.id, "DISCONNECTED");
    await policy({ version: 1, channels: { INSTAGRAM: { connectionLimit: 0 } } });
    await expect(setAccountStatus(tenantId, view.id, "CONNECTED")).rejects.toMatchObject({ statusCode: 403 });
    await expect(upsertAccount(tenantId, { igUserId: "111", username: "one" })).resolves.toMatchObject({ connected: true });
  });
  it("explicit native disable blocks reconnect even for a saved active identity", async () => {
    await social("one");
    await policy({ version: 1, channels: { FACEBOOK: { enabled: false } } });
    await expect(social("one")).rejects.toMatchObject({ statusCode: 403 });
    expect(await prisma.socialAccount.count({ where: { tenantId } })).toBe(1);
  });
  it("serializes catalog connections and counts recoverable ERROR rows", async () => {
    await policy({ version: 1, integrations: { allowedTypes: ["ZAPIER", "MAKE"], connectionLimit: 1 } });
    const outcomes = await Promise.allSettled([connectIntegration(tenantId, { provider: "ZAPIER" }), connectIntegration(tenantId, { provider: "MAKE" })]);
    expect(outcomes.filter(item => item.status === "fulfilled")).toHaveLength(1);
    const row = await prisma.integration.findFirstOrThrow({ where: { tenantId } });
    await prisma.integration.update({ where: { id: row.id }, data: { status: "ERROR" } });
    await expect(updateIntegration(tenantId, row.id, { label: "Recovered", status: "CONNECTED" })).resolves.toMatchObject({ id: row.id });
    await expect(connectIntegration(tenantId, { provider: "ZAPIER" })).rejects.toMatchObject({ statusCode: 403 });
    await updateIntegration(tenantId, row.id, { status: "DISABLED" });
    await expect(connectIntegration(tenantId, { provider: "MAKE" })).resolves.toMatchObject({ provider: "MAKE" });
  });
  it("does not count dedicated payment/webhook records in catalog capacity or gate their own workflow", async () => {
    await prisma.integration.createMany({ data: ["RAZORPAY", "INCOMING_WEBHOOK"].map(provider => ({ tenantId, provider: provider as "RAZORPAY" | "INCOMING_WEBHOOK", label: "Dedicated fixture" })) });
    await policy({ version: 1, integrations: { allowedTypes: ["ZAPIER"], connectionLimit: 1 } });
    await expect(connectIntegration(tenantId, { provider: "ZAPIER" })).resolves.toMatchObject({ provider: "ZAPIER" });
    await expect(assertIntegrationDispatchAllowed(tenantId, "RAZORPAY")).resolves.toBeUndefined();
    await expect(assertIntegrationDispatchAllowed(tenantId, "INCOMING_WEBHOOK")).resolves.toBeUndefined();
    await expect(connectIntegration(tenantId, { provider: "RAZORPAY" })).rejects.toMatchObject({ statusCode: 400 });
  });
  it("enforces allowlists before credential resolution and retains history/disconnect", async () => {
    const row = await connectIntegration(tenantId, { provider: "GOOGLE_SHEETS" });
    await policy({ version: 1, integrations: { allowedTypes: [], connectionLimit: 0 } });
    await expect(getConnectorCredential(tenantId, row.id)).rejects.toMatchObject({ statusCode: 403 });
    await expect(assertIntegrationDispatchAllowed(tenantId, "GOOGLE_SHEETS")).rejects.toMatchObject({ statusCode: 403 });
    await expect(updateIntegration(tenantId, row.id, { status: "DISABLED" })).resolves.toMatchObject({ id: row.id, status: "DISABLED" });
    expect(await prisma.integration.findUnique({ where: { id: row.id } })).not.toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });
  it("does not apply a lowered count cap to existing allowed dispatch", async () => {
    await connectIntegration(tenantId, { provider: "ZAPIER" });
    await policy({ version: 1, integrations: { allowedTypes: ["ZAPIER"], connectionLimit: 0 } });
    await expect(assertIntegrationDispatchAllowed(tenantId, "ZAPIER")).resolves.toBeUndefined();
    await expect(connectIntegration(tenantId, { provider: "ZAPIER" })).rejects.toMatchObject({ statusCode: 403 });
  });
  it("fails closed for malformed policies and suspended parent without writing a connection", async () => {
    await policy({ version: 99 });
    await expect(social("one")).rejects.toMatchObject({ statusCode: 403 });
    await policy(null);
    const parent = await prisma.tenant.create({ data: { name: marker, status: "SUSPENDED" } }); ownTenants.push(parent.id);
    await prisma.tenant.update({ where: { id: tenantId }, data: { parentTenantId: parent.id } });
    await expect(connectIntegration(tenantId, { provider: "ZAPIER" })).rejects.toMatchObject({ statusCode: 403 });
    expect(await prisma.integration.count({ where: { tenantId } })).toBe(0);
    expect(await prisma.socialAccount.count({ where: { tenantId } })).toBe(0);
  });
});
