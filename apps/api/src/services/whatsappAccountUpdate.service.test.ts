import { beforeEach, describe, expect, it, vi } from "vitest";
import { stampVerifiedMetaBusinessId } from "../lib/metaDirectBilling";

const m = vi.hoisted(() => ({ transaction: vi.fn(), lock: vi.fn(), tenants: vi.fn(), event: vi.fn(), create: vi.fn(), tenantUpdate: vi.fn(), numberUpdate: vi.fn() }));
vi.mock("@nexaflow/db", async (original) => ({ ...await original<typeof import("@nexaflow/db")>(), prisma: { $transaction: m.transaction } }));
import { ingestWhatsAppAccountUpdate } from "./whatsappAccountUpdate.service";

const timestamp = 1796200000;
const now = new Date((timestamp + 60) * 1000);
const tenant = { id: "tenant-a", wabaId: "100", metaBusinessId: stampVerifiedMetaBusinessId("300"), wabaLastSyncedAt: null };
const run = (value: unknown, extra = {}) => ingestWhatsAppAccountUpdate({ entryId: "100", timestamp, value, appId: "900", now, ...extra });
const partner = (event = "PARTNER_REMOVED") => ({ event, waba_info: { waba_id: "100", owner_business_id: "300" } });

beforeEach(() => {
  vi.resetAllMocks();
  m.transaction.mockImplementation(work => work({ $executeRaw: m.lock, tenant: { findMany: m.tenants, updateMany: m.tenantUpdate }, wabaNumber: { findMany: vi.fn().mockResolvedValue([]), updateMany: m.numberUpdate }, whatsAppAccountEvent: { findFirst: m.event, create: m.create } }));
  m.tenants.mockResolvedValue([tenant]);
  m.event.mockResolvedValue(null);
  m.tenantUpdate.mockResolvedValue({ count: 1 });
  m.numberUpdate.mockResolvedValue({ count: 1 });
});

describe("Signed WhatsApp account lifecycle facts", () => {
  it("uses the nested customer account, not the partner entry identity", async () => {
    expect(await run(partner(), { entryId: "777" })).toBe("recorded");
    expect(m.tenants).toHaveBeenCalledWith(expect.objectContaining({ where: { OR: [{ wabaId: "100" }, { wabaNumbers: { some: { wabaId: "100" } } }] }, take: 2 }));
    expect(m.create).toHaveBeenCalledWith({ data: expect.objectContaining({ tenantId: "tenant-a", wabaId: "100", event: "PARTNER_REMOVED", healthStatus: "DISCONNECTED", applied: true }) });
    const changed = m.tenantUpdate.mock.calls[0][0];
    expect(changed.where).toMatchObject({ id: "tenant-a", wabaId: "100", metaBusinessId: stampVerifiedMetaBusinessId("300") });
    expect(changed.data).toEqual({ wabaAccountStatus: "DISCONNECTED", wabaLastSyncError: expect.stringContaining("WhatsApp Manager") });
    expect(m.numberUpdate.mock.calls[0][0]).toEqual({ where: { tenantId: "tenant-a", wabaId: "100", tenant: { metaBusinessId: stampVerifiedMetaBusinessId("300") } }, data: { accountStatus: "DISCONNECTED" } });
  });

  it("strips tokens and raw reasons before persistence and hashes only allowlisted facts", async () => {
    await run({ ...partner(), access_token: "DO-NOT-STORE-TOKEN", reason: "DO-NOT-STORE-REASON", waba_info: { ...partner().waba_info, password: "DO-NOT-STORE-PASSWORD" } });
    const first = m.create.mock.calls[0][0].data;
    await run(partner());
    expect(m.create.mock.calls[1][0].data.eventKey).toBe(first.eventKey);
    expect(JSON.stringify(first)).not.toMatch(/DO-NOT-STORE|access_token|password|reason/);
    expect(first.facts).toEqual(partner());
  });

  it("ignores a foreign business owner and an app-specific event for a different app", async () => {
    expect(await run({ ...partner(), waba_info: { waba_id: "100", owner_business_id: "301" } })).toBe("ignored");
    expect(await run({ ...partner("PARTNER_APP_UNINSTALLED"), waba_info: { ...partner().waba_info, partner_app_id: "901" } })).toBe("ignored");
    expect(await run(partner("PARTNER_APP_INSTALLED"))).toBe("ignored");
    expect(m.create).not.toHaveBeenCalled(); expect(m.tenantUpdate).not.toHaveBeenCalled();
  });

  it("accepts the configured app only and preserves credentials, billing stamps and operator flags", async () => {
    await run({ ...partner("PARTNER_APP_UNINSTALLED"), waba_info: { ...partner().waba_info, partner_app_id: "900" } });
    expect(m.tenantUpdate.mock.calls[0][0].data).toEqual({ wabaAccountStatus: "ACCESS_REVOKED", wabaLastSyncError: expect.any(String) });
    expect(m.numberUpdate.mock.calls[0][0].data).toEqual({ accountStatus: "ACCESS_REVOKED" });
  });

  it("checks every supplied owner and rejects undocumented cross-account nesting", async () => {
    expect(await run({ event: "ACCOUNT_DELETED", waba_info: { waba_id: "101", owner_business_id: "300" } })).toBe("ignored");
    expect(await run({ event: "PARTNER_CLIENT_CERTIFICATION_STATUS_UPDATE", waba_info: { waba_id: "100", owner_business_id: "300" }, partner_client_certification_info: { client_business_id: "301", status: "APPROVED" } })).toBe("ignored");
    expect(m.create).not.toHaveBeenCalled(); expect(m.tenantUpdate).not.toHaveBeenCalled();
  });

  it("never resolves a partner event without its nested account or provisions unknown/ambiguous owners", async () => {
    expect(await run({ event: "PARTNER_REMOVED" })).toBe("ignored");
    expect(m.transaction).not.toHaveBeenCalled();
    m.tenants.mockResolvedValue([]);
    expect(await run(partner())).toBe("ignored");
    m.tenants.mockResolvedValue([tenant, { ...tenant, id: "tenant-b" }]);
    expect(await run(partner())).toBe("ignored");
    expect(m.create).not.toHaveBeenCalled(); expect(m.tenantUpdate).not.toHaveBeenCalled();
  });

  it("deduplicates a durable claim before changing health", async () => {
    m.event.mockResolvedValueOnce({ id: "already-recorded" });
    expect(await run(partner())).toBe("duplicate");
    expect(m.create).not.toHaveBeenCalled(); expect(m.tenantUpdate).not.toHaveBeenCalled(); expect(m.numberUpdate).not.toHaveBeenCalled();
    expect(m.lock).toHaveBeenCalledTimes(1);
  });

  it.each([timestamp, timestamp + 1])("records an older/equal-time adverse fact without overwriting a newer lifecycle anchor (%s)", async time => {
    m.event.mockResolvedValueOnce(null).mockResolvedValueOnce({ providerEventAt: new Date(time * 1000) });
    await run({ event: "ACCOUNT_DELETED" });
    expect(m.create).toHaveBeenCalledWith({ data: expect.objectContaining({ applied: false, healthStatus: "DELETED" }) });
    expect(m.tenantUpdate).not.toHaveBeenCalled(); expect(m.numberUpdate).not.toHaveBeenCalled();
  });

  it.each(["ACCOUNT_RECONNECTED", "PARTNER_ADDED", "UNRECOGNIZED_ACCOUNT_EVENT"])("records %s without restoring access or changing health", async event => {
    await run(event.startsWith("PARTNER") ? partner(event) : { event });
    expect(m.create).toHaveBeenCalledWith({ data: expect.objectContaining({ event, applied: false, healthStatus: null }) });
    expect(m.tenantUpdate).not.toHaveBeenCalled(); expect(m.numberUpdate).not.toHaveBeenCalled();
  });

  it("keeps verification approval as a fact without creating a direct-billing marker", async () => {
    await run({ event: "PARTNER_CLIENT_CERTIFICATION_STATUS_UPDATE", partner_client_certification_info: { client_business_id: "300", status: "APPROVED", rejection_reasons: ["SENSITIVE"] } });
    expect(m.create).toHaveBeenCalledWith({ data: expect.objectContaining({ applied: false }) });
    expect(m.tenantUpdate).not.toHaveBeenCalled();
    expect(JSON.stringify(m.create.mock.calls)).not.toContain("SENSITIVE");
  });

  it("does not turn a single-phone restriction into account-wide restrictions", async () => {
    await run({ event: "ACCOUNT_RESTRICTION", phone_number: "15550783881", restriction_info: [{ restriction_type: "RESTRICTED_BIZ_INITIATED_CALLING", remediation: "PRIVATE" }] });
    expect(m.create).toHaveBeenCalledWith({ data: expect.objectContaining({ phoneNumber: "15550783881", applied: false }) });
    expect(m.tenantUpdate).not.toHaveBeenCalled(); expect(m.numberUpdate).not.toHaveBeenCalled();
  });

  it("does not overwrite a newer explicit primary health recheck", async () => {
    m.tenants.mockResolvedValue([{ ...tenant, wabaLastSyncedAt: new Date((timestamp + 1) * 1000) }]);
    await run({ event: "ACCOUNT_OFFBOARDED" });
    expect(m.tenantUpdate).not.toHaveBeenCalled();
    expect(m.numberUpdate).toHaveBeenCalledWith({ where: { tenantId: "tenant-a", wabaId: "100", tenant: { metaBusinessId: stampVerifiedMetaBusinessId("300") }, isPrimary: false }, data: { accountStatus: "OFFBOARDED" } });
  });

  it("excludes the primary mirror if its health/ownership CAS lost a concurrent update", async () => {
    m.tenantUpdate.mockResolvedValue({ count: 0 });
    await run({ event: "ACCOUNT_DELETED" });
    expect(m.numberUpdate).toHaveBeenCalledWith({ where: { tenantId: "tenant-a", wabaId: "100", tenant: { metaBusinessId: stampVerifiedMetaBusinessId("300") }, isPrimary: false }, data: { accountStatus: "DELETED" } });
  });

  it("ignores malformed/missing/far-future provider timestamps and malformed facts", async () => {
    for (const extra of [{ timestamp: undefined }, { timestamp: "1796200000" }, { timestamp: timestamp + 1000 }, { entryId: "not-an-id" }]) expect(await run(partner(), extra)).toBe("ignored");
    expect(await run({ event: "DISABLED_UPDATE", ban_info: { waba_ban_state: "invented" } })).toBe("ignored");
    expect(m.transaction).not.toHaveBeenCalled();
  });

  it("propagates persistence failure so the signed callback can retry atomically", async () => {
    m.create.mockRejectedValue(new Error("Fixture write failure"));
    await expect(run(partner())).rejects.toThrow("Fixture write failure");
  });
});
