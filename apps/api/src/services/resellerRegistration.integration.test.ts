import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@nexaflow/db";
import { activateResellerRegistration, activateWhiteLabelRegistration, requestResellerRegistration, requestWhiteLabelRegistration } from "./resellerRegistration.service";
import { getPartnerProgramStatus, payTierFee } from "./partnerProgram.service";
import { prepareWhiteLabelSetup } from "./whitelabel.service";

const fixtures = vi.hoisted(() => ({ redis: new Map<string, string>(), send: vi.fn() }));
vi.mock("../lib/redis", () => ({ getRedis: async () => ({
  get: async (key: string) => fixtures.redis.get(key) ?? null,
  set: async (key: string, value: string, options?: { NX?: boolean }) => {
    if (options?.NX && fixtures.redis.has(key)) return null;
    fixtures.redis.set(key, value); return "OK";
  },
  del: async (key: string) => fixtures.redis.delete(key),
}) }));
vi.mock("./email.service", () => ({ sendEmail: fixtures.send }));

const prefix = `registration-integration-${randomUUID()}`;
const paidCode = "SELF_SERVICE_TEST_PAID";
const amount = 15_000;
const meta = { ipAddress: "192.0.2.1", userAgent: "Registration integration test" };
let resellerTierId = "";
let paidTierId = "";
const identity = (kind: string) => ({ name: "Alex Owner", company: `${prefix}-${kind}`, email: `${prefix}-${kind}@example.test` });
function tokenFromMail() {
  const text = String(fixtures.send.mock.lastCall?.[0]?.text ?? "");
  const line = text.split("\n").find(value => value.startsWith("https://"));
  if (!line) throw new Error("Registration fixture did not get an email link");
  return new URL(line).searchParams.get("token")!;
}

describe.skipIf(process.env.NEXAFLOW_PARTNER_FUNDING_DB_TEST !== "1")("Self-service registration on isolated PostgreSQL", () => {
  beforeAll(async () => {
    const url = new URL(process.env.DATABASE_URL ?? "");
    if (url.hostname !== "127.0.0.1" || !/^\/nexaflow_commerce_[a-z\d_]+$/.test(url.pathname)) throw new Error("An isolated local commerce database is required");
    vi.stubEnv("NEXTEDLY_SPLIT_ORIGINS", "true");
    vi.stubEnv("API_URL", "https://api.nexadly.com");
    vi.stubEnv("MANAGED_RESELLER_DOMAINS_ENABLED", "false");
    resellerTierId = (await prisma.partnerTier.findUniqueOrThrow({ where: { code: "RESELLER" } })).id;
    paidTierId = (await prisma.partnerTier.create({ data: { code: paidCode, name: "Fixture White-label", feePaise: amount, whiteLabel: true, isActive: true, termMonths: 12 } })).id;
  });
  beforeEach(() => { fixtures.redis.clear(); fixtures.send.mockReset(); fixtures.send.mockResolvedValue(undefined); });
  afterAll(async () => {
    await prisma.partnerApplication.deleteMany({ where: { email: { startsWith: prefix } } });
    await prisma.tenant.deleteMany({ where: { name: { startsWith: prefix } } });
    await prisma.partnerTier.deleteMany({ where: { id: { in: [paidTierId].filter(Boolean) } } });
    vi.unstubAllEnvs();
    await prisma.$disconnect();
  });

  it("creates the verified reseller and reserved hostname exactly once after its one-time link", async () => {
    const input = identity("reseller");
    await requestResellerRegistration(input);
    expect(await prisma.user.count({ where: { email: input.email } })).toBe(0);
    const token = tokenFromMail();
    await activateResellerRegistration(token, "Fixture secure password", meta);
    const owner = await prisma.user.findFirstOrThrow({ where: { email: input.email }, include: { tenant: { include: { domains: true } } } });
    expect(owner).toMatchObject({ role: "WHITE_LABEL_ADMIN", partnerRole: "OWNER", status: "ACTIVE", emailVerified: expect.any(Date) });
    expect(owner.tenant).toMatchObject({ partnerTierId: resellerTierId, partnerFirstTermPaymentRequired: false });
    expect(owner.tenant!.domains).toHaveLength(1);
    expect(owner.tenant!.domains[0]).toMatchObject({ portalType: "PARTNER", status: "PENDING_DNS" });
    expect(await prisma.passwordResetToken.count({ where: { userId: owner.id, usedAt: { not: null } } })).toBe(1);
    await expect(activateResellerRegistration(token, "Different fixture password", meta)).rejects.toMatchObject({ statusCode: 401 });
    expect(await prisma.user.count({ where: { email: input.email } })).toBe(1);
  });

  it("creates the White-label owner unpaid and unlocks setup only with a real wallet fee debit", async () => {
    const input = identity("white-label");
    await requestWhiteLabelRegistration({ ...input, tierCode: paidCode });
    await activateWhiteLabelRegistration(tokenFromMail(), "Fixture secure password", meta);
    const owner = await prisma.user.findFirstOrThrow({ where: { email: input.email } });
    const tenantId = owner.tenantId!;
    expect((await getPartnerProgramStatus(tenantId)).tierFee).toMatchObject({ firstPaymentRequired: true, canPay: true });
    await expect(prepareWhiteLabelSetup(tenantId, "inbox.fixture.example", {})).rejects.toMatchObject({ statusCode: 403 });
    expect(await prisma.domain.count({ where: { tenantId } })).toBe(0);
    await prisma.wallet.create({ data: { tenantId, type: "PARTNER_CREDIT", balanceCredits: amount } });
    await payTierFee(tenantId, owner.id);
    expect((await getPartnerProgramStatus(tenantId)).tierFee).toMatchObject({ firstPaymentRequired: false });
    expect(await prisma.wallet.findUniqueOrThrow({ where: { tenantId_type: { tenantId, type: "PARTNER_CREDIT" } } })).toMatchObject({ balanceCredits: 0 });
    expect(await prisma.walletTransaction.count({ where: { tenantId, type: "PARTNER_TIER_FEE", direction: "DEBIT", amountCredits: amount } })).toBe(1);
    expect((await prepareWhiteLabelSetup(tenantId, "inbox.fixture.example", {})).created).toBe(true);
  });
});
