import { randomUUID } from "node:crypto";
import { prisma } from "@nexaflow/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { stampVerifiedMetaBusinessId } from "../lib/metaDirectBilling";
import { ingestWhatsAppAccountUpdate } from "./whatsappAccountUpdate.service";

describe.skipIf(process.env.NEXAFLOW_ACCOUNT_UPDATE_DB_TEST !== "1")("Account lifecycle ownership and claims on isolated PostgreSQL", () => {
  const prefix = `account-update-fixture-${randomUUID()}`;
  const tenants = new Set<string>();
  const at = Math.floor(Date.now() / 1000) - 60;
  let tenantId: string;
  let wabaId: string;
  let phoneId: string;
  let beforeHealthWrite: (() => Promise<void>) | null = null;
  const businessId = "300";

  beforeAll(() => {
    const url = new URL(process.env.DATABASE_URL ?? "");
    if (url.hostname !== "127.0.0.1" || !url.port || !/^\/nexaflow_(?:account_update_[a-z\d_]+|calling_test_wa)$/.test(url.pathname)) throw new Error("An isolated local account-update database is required.");
    for (const override of [process.env.DATABASE_URL_POOLED, process.env.DATABASE_URL_READ]) if (override && new URL(override).href !== url.href) throw new Error("All test DB connections must use the same isolated database.");
    // Pause only this fixture's tenant CAS to commit a competing real health
    // recheck after the service snapshot, without mocking its database writes.
    prisma.$use(async (params, next) => {
      if (beforeHealthWrite && params.model === "Tenant" && params.action === "updateMany" && params.args.where.id === tenantId) {
        const competingWrite = beforeHealthWrite;
        beforeHealthWrite = null;
        await competingWrite();
      }
      return next(params);
    });
  });
  async function workspace(account: string) {
    const tenant = await prisma.tenant.create({ data: { name: prefix, type: "BUSINESS", wabaId: account, metaBusinessId: stampVerifiedMetaBusinessId(businessId), wabaPhoneNumber: `${account}1`, wabaAccessToken: "fixture-secret-never-sent", wabaAccountStatus: "APPROVED" } });
    tenants.add(tenant.id);
    await prisma.wabaNumber.create({ data: { tenantId: tenant.id, wabaId: account, phoneNumberId: `${account}1`, isPrimary: true, accountStatus: "APPROVED", accessToken: "fixture-secret-never-sent", status: "ACTIVE" } });
    return tenant;
  }
  const run = (event: string, timestamp = at, extra = {}) => ingestWhatsAppAccountUpdate({ entryId: wabaId, timestamp, value: { event, ...extra }, appId: "900" });

  beforeEach(async () => {
    vi.stubGlobal("fetch", vi.fn(() => { throw new Error("External provider calls are forbidden in lifecycle tests."); }));
    wabaId = `${Date.now()}${Math.floor(Math.random() * 10000)}`;
    const tenant = await workspace(wabaId);
    tenantId = tenant.id;
    phoneId = tenant.wabaPhoneNumber!;
  });
  afterEach(async () => {
    beforeHealthWrite = null;
    vi.unstubAllGlobals();
    await prisma.tenant.deleteMany({ where: { id: { in: [...tenants] }, name: prefix } });
    tenants.clear();
  });
  afterAll(() => prisma.$disconnect());

  it("concurrent duplicate callbacks commit one event and preserve direct billing credentials and flags", async () => {
    const results = await Promise.all([run("ACCOUNT_DELETED"), run("ACCOUNT_DELETED")]);
    expect(results.sort()).toEqual(["duplicate", "recorded"]);
    expect(await prisma.whatsAppAccountEvent.count({ where: { tenantId, wabaId } })).toBe(1);
    const tenant = await prisma.tenant.findUniqueOrThrow({ where: { id: tenantId } });
    expect(tenant).toMatchObject({ wabaAccountStatus: "DELETED", metaBusinessId: stampVerifiedMetaBusinessId(businessId), wabaAccessToken: "fixture-secret-never-sent", wabaPhoneNumber: phoneId, status: "ACTIVE" });
    const number = await prisma.wabaNumber.findUniqueOrThrow({ where: { phoneNumberId: phoneId } });
    expect(number).toMatchObject({ status: "ACTIVE", accountStatus: "DELETED", accessToken: "fixture-secret-never-sent" });
    expect(await prisma.walletTransaction.count({ where: { tenantId } })).toBe(0);
  });

  it("uses nested customer WABA while keeping the partner entry tenant unchanged", async () => {
    const partner = await workspace(`${wabaId}9`);
    expect(await ingestWhatsAppAccountUpdate({ entryId: partner.wabaId, timestamp: at, appId: "900", value: { event: "PARTNER_REMOVED", access_token: "RAW-SECRET", waba_info: { waba_id: wabaId, owner_business_id: businessId } } })).toBe("recorded");
    expect((await prisma.tenant.findUniqueOrThrow({ where: { id: tenantId } })).wabaAccountStatus).toBe("DISCONNECTED");
    expect((await prisma.tenant.findUniqueOrThrow({ where: { id: partner.id } })).wabaAccountStatus).toBe("APPROVED");
    expect(await prisma.whatsAppAccountEvent.count({ where: { tenantId: partner.id } })).toBe(0);
    expect(JSON.stringify(await prisma.whatsAppAccountEvent.findMany({ where: { tenantId } }))).not.toContain("RAW-SECRET");
  });

  it("records stale facts and reconnection without reverting warnings or reactivating a number", async () => {
    await run("ACCOUNT_OFFBOARDED", at + 10);
    await run("ACCOUNT_DELETED", at);
    await prisma.wabaNumber.update({ where: { phoneNumberId: phoneId }, data: { status: "DISABLED" } });
    await run("ACCOUNT_RECONNECTED", at + 30);
    await run("DISABLED_UPDATE", at + 20, { ban_info: { waba_ban_state: "DISABLE" } });
    expect((await prisma.tenant.findUniqueOrThrow({ where: { id: tenantId } })).wabaAccountStatus).toBe("OFFBOARDED");
    expect((await prisma.wabaNumber.findUniqueOrThrow({ where: { phoneNumberId: phoneId } })).status).toBe("DISABLED");
    expect(await prisma.whatsAppAccountEvent.count({ where: { tenantId, applied: true } })).toBe(1);
  });

  it("does not write facts for wrong owner/app or ambiguous saved account ownership", async () => {
    expect(await run("PARTNER_REMOVED", at, { waba_info: { waba_id: wabaId, owner_business_id: "301" } })).toBe("ignored");
    expect(await run("PARTNER_APP_UNINSTALLED", at, { waba_info: { waba_id: wabaId, owner_business_id: businessId, partner_app_id: "901" } })).toBe("ignored");
    const ambiguous = await prisma.tenant.create({ data: { name: prefix, wabaId, metaBusinessId: stampVerifiedMetaBusinessId(businessId) } });
    tenants.add(ambiguous.id);
    expect(await run("ACCOUNT_DELETED")).toBe("ignored");
    expect(await prisma.whatsAppAccountEvent.count({ where: { tenantId } })).toBe(0);
    expect((await prisma.tenant.findUniqueOrThrow({ where: { id: tenantId } })).wabaAccountStatus).toBe("APPROVED");
  });

  it("updates a secondary WABA health mirror without touching the primary account", async () => {
    const secondaryWaba = `${wabaId}8`;
    const secondaryPhone = `${secondaryWaba}1`;
    await prisma.wabaNumber.create({ data: { tenantId, wabaId: secondaryWaba, phoneNumberId: secondaryPhone, accessToken: "fixture-secondary-secret", accountStatus: "APPROVED", status: "ACTIVE" } });
    await ingestWhatsAppAccountUpdate({ entryId: secondaryWaba, timestamp: at, appId: "900", value: { event: "ACCOUNT_DELETED" } });
    expect((await prisma.wabaNumber.findUniqueOrThrow({ where: { phoneNumberId: secondaryPhone } })).accountStatus).toBe("DELETED");
    expect((await prisma.tenant.findUniqueOrThrow({ where: { id: tenantId } })).wabaAccountStatus).toBe("APPROVED");
    expect((await prisma.wabaNumber.findUniqueOrThrow({ where: { phoneNumberId: phoneId } })).accountStatus).toBe("APPROVED");
  });

  it("preserves a primary health recheck committed after the event handler's initial read", async () => {
    beforeHealthWrite = async () => {
      await prisma.tenant.update({ where: { id: tenantId }, data: { wabaLastSyncedAt: new Date((at + 10) * 1000), wabaAccountStatus: "APPROVED", wabaLastSyncError: null } });
      await prisma.wabaNumber.update({ where: { phoneNumberId: phoneId }, data: { accountStatus: "APPROVED" } });
    };
    expect(await run("ACCOUNT_DELETED")).toBe("recorded");
    expect((await prisma.tenant.findUniqueOrThrow({ where: { id: tenantId } })).wabaAccountStatus).toBe("APPROVED");
    expect((await prisma.wabaNumber.findUniqueOrThrow({ where: { phoneNumberId: phoneId } })).accountStatus).toBe("APPROVED");
    expect(await prisma.whatsAppAccountEvent.count({ where: { tenantId, applied: false } })).toBe(1);
  });

  it("rejects conflicting certification owners and undocumented nested-account retargeting", async () => {
    const foreign = await workspace(`${wabaId}9`);
    expect(await run("ACCOUNT_DELETED", at, { waba_info: { waba_id: foreign.wabaId, owner_business_id: businessId } })).toBe("ignored");
    expect(await run("PARTNER_CLIENT_CERTIFICATION_STATUS_UPDATE", at, { waba_info: { waba_id: wabaId, owner_business_id: businessId }, partner_client_certification_info: { client_business_id: "301", status: "APPROVED" } })).toBe("ignored");
    expect(await prisma.whatsAppAccountEvent.count({ where: { tenantId: { in: [tenantId, foreign.id] } } })).toBe(0);
    expect((await prisma.tenant.findUniqueOrThrow({ where: { id: foreign.id } })).wabaAccountStatus).toBe("APPROVED");
  });

  it("keeps unknown and single-phone events as allowlisted facts only", async () => {
    await run("FUTURE_EVENT_TYPE", at);
    await run("ACCOUNT_RESTRICTION", at + 1, { phone_number: "15550783881", restriction_info: [{ restriction_type: "RESTRICTED_BIZ_INITIATED_CALLING", remediation: "RAW-REMEDIATION" }] });
    expect((await prisma.tenant.findUniqueOrThrow({ where: { id: tenantId } })).wabaAccountStatus).toBe("APPROVED");
    expect((await prisma.wabaNumber.findUniqueOrThrow({ where: { phoneNumberId: phoneId } })).accountStatus).toBe("APPROVED");
    const events = await prisma.whatsAppAccountEvent.findMany({ where: { tenantId } });
    expect(events).toHaveLength(2); expect(events.every(event => !event.applied)).toBe(true);
    expect(JSON.stringify(events)).not.toContain("RAW-REMEDIATION");
  });
});
