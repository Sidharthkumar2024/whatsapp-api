import { Prisma } from "@nexaflow/db";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  tenantFindFirst: vi.fn(),
  domainFindFirst: vi.fn(),
  domainFindMany: vi.fn(),
  domainUpdateMany: vi.fn(),
  domainCreateMany: vi.fn(),
  auditCreate: vi.fn(),
  auditFindFirst: vi.fn(),
  transaction: vi.fn(),
}));

vi.mock("@nexaflow/db", async (original) => {
  const actual = await original<typeof import("@nexaflow/db")>();
  return {
    ...actual,
    prisma: {
      tenant: { findFirst: mocks.tenantFindFirst },
      domain: { findFirst: mocks.domainFindFirst, findMany: mocks.domainFindMany, createMany: mocks.domainCreateMany, updateMany: mocks.domainUpdateMany },
      auditLog: { create: mocks.auditCreate, findFirst: mocks.auditFindFirst },
      $transaction: mocks.transaction,
    },
  };
});

import { assertExternallyManagedDomain, assertUnmanagedHostname, isManagedResellerHostname, MANAGED_RESELLER_TOKEN_PREFIX } from "../lib/resellerManagedHost";
import { getManagedResellerSubdomain, reserveManagedResellerSubdomain, retryPendingManagedResellerDomains } from "./managedResellerSubdomain.service";

const tenantId = "reseller-workspace";
const actor = { userId: "reseller-owner" };
const hostname = "reseller-review.nexadly.com";
const target = "12345678-1234-1234-1234-123456789abc.cfargotunnel.com";
const zoneId = "a".repeat(32);
const now = new Date("2026-11-21T08:00:00Z");
const row = { id: "managed-domain", domain: hostname, tenantId, status: "FAILED", lastError: null, updatedAt: new Date("2026-11-21T07:50:00Z") };
const existing = { type: "CNAME", name: hostname, content: target, proxied: true };
const records = (result: unknown[]) => Response.json({ success: true, result });
const ready = () => new Response(null, { status: 204, headers: { "x-nexaflow-managed-reseller": "ready" } });

function configure() {
  vi.stubEnv("MANAGED_RESELLER_DOMAINS_ENABLED", "true");
  vi.stubEnv("MANAGED_RESELLER_DNS_API_TOKEN", "test-only-dns-token");
  vi.stubEnv("CLOUDFLARE_ZONE_ID", zoneId);
  vi.stubEnv("MANAGED_RESELLER_CNAME_TARGET", `${target.toUpperCase()}.`);
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("API_URL", "https://api.nexadly.com");
  vi.stubEnv("NEXTEDLY_SPLIT_ORIGINS", "true");
  vi.stubEnv("WEB_URL", "http://localhost:3000");
  vi.stubEnv("MANAGED_RESELLER_DOMAINS_ENABLED", "false");
  mocks.tenantFindFirst.mockResolvedValue({ name: "  Déjà Vu Studio  " });
  mocks.domainFindFirst.mockResolvedValue(null);
  mocks.domainFindMany.mockResolvedValue([row]);
  mocks.domainUpdateMany.mockResolvedValue({ count: 1 });
  mocks.auditFindFirst.mockResolvedValue(actor);
  mocks.domainCreateMany.mockResolvedValue({ count: 1 });
  mocks.transaction.mockImplementation((callback) => callback({
    tenant: { findFirst: mocks.tenantFindFirst },
    domain: { findFirst: mocks.domainFindFirst, createMany: mocks.domainCreateMany, updateMany: mocks.domainUpdateMany },
    auditLog: { create: mocks.auditCreate, findFirst: mocks.auditFindFirst },
  }));
});

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("managed reseller reservations", () => {
  it("returns a canonical fallback and leaves an eligible GET read-only", async () => {
    expect(await getManagedResellerSubdomain(tenantId)).toEqual({
      hostname: null,
      status: "NOT_RESERVED",
      loginUrl: "https://login.nexadly.com/login",
    });
    expect(mocks.tenantFindFirst).toHaveBeenCalledWith({
      where: {
        id: tenantId, type: "WHITE_LABEL", status: "ACTIVE", partnerModel: "RESELLER",
        partnerTier: { is: { code: "RESELLER", isActive: true, whiteLabel: false } },
      },
      select: { name: true },
    });
    expect(mocks.domainFindFirst.mock.calls[0][0].where).toMatchObject({
      tenantId, portalType: "PARTNER", verificationToken: { startsWith: MANAGED_RESELLER_TOKEN_PREFIX },
    });
    expect(mocks.domainCreateMany).not.toHaveBeenCalled();
  });

  it("does not look up or allocate a hostname outside an eligible workspace", async () => {
    mocks.tenantFindFirst.mockResolvedValue(null);
    expect(await getManagedResellerSubdomain("other-workspace")).toMatchObject({ status: "NOT_ELIGIBLE", hostname: null });
    await expect(reserveManagedResellerSubdomain("other-workspace", actor)).rejects.toMatchObject({ statusCode: 403 });
    expect(mocks.domainFindFirst).not.toHaveBeenCalled();
    expect(mocks.domainCreateMany).not.toHaveBeenCalled();
  });

  it("only assigns managed names in the exact configured Nexadly split deployment", async () => {
    vi.stubEnv("API_URL", "https://api.nexadly.com.example.test");
    expect(await reserveManagedResellerSubdomain(tenantId, actor)).toEqual({
      hostname: null, status: "UNAVAILABLE", loginUrl: "http://localhost:3000/login",
    });
    expect(mocks.domainCreateMany).not.toHaveBeenCalled();
  });

  it("allocates a first-level pending alias and keeps it after the workspace is renamed", async () => {
    const reservation = await reserveManagedResellerSubdomain(tenantId, actor);
    expect(reservation).toEqual({
      hostname: "reseller-deja-vu-studio.nexadly.com",
      status: "PENDING_INFRASTRUCTURE",
      loginUrl: "https://login.nexadly.com/login",
    });
    expect(mocks.domainCreateMany).toHaveBeenCalledWith({
      data: expect.objectContaining({
        tenantId, domain: reservation.hostname, portalType: "PARTNER", status: "PENDING_DNS",
        cnameValue: "whatsapp.nexadly.com", verificationToken: expect.stringMatching(/^managed-reseller-v1-.+/),
      }),
      skipDuplicates: true,
    });
    expect(mocks.auditCreate.mock.calls[0][0].data).toMatchObject({
      tenantId, ...actor, action: "CREATE", resource: "ManagedResellerSubdomain", resourceId: reservation.hostname,
    });

    mocks.tenantFindFirst.mockResolvedValue({ name: "Rebranded Studio" });
    mocks.domainFindFirst.mockResolvedValue({ domain: reservation.hostname });
    expect(await reserveManagedResellerSubdomain(tenantId, actor)).toEqual(reservation);
    expect(mocks.domainCreateMany).toHaveBeenCalledTimes(1);
    expect(mocks.auditCreate).toHaveBeenCalledTimes(1);
  });

  it("does not overwrite a taken name and keeps the fallback label within DNS limits", async () => {
    mocks.tenantFindFirst.mockResolvedValue({ name: "a".repeat(100) });
    mocks.domainCreateMany.mockResolvedValueOnce({ count: 0 });
    const reservation = await reserveManagedResellerSubdomain(tenantId, actor);
    expect(reservation.hostname).toMatch(/^reseller-a+-[a-f0-9]{10}\.nexadly\.com$/);
    expect(reservation.hostname?.split(".")[0]).toHaveLength(63);
    expect(mocks.domainCreateMany).toHaveBeenCalledTimes(2);
    expect(mocks.auditCreate).toHaveBeenCalledTimes(1);
  });

  it("reconciles a serializable race by reading the reservation again", async () => {
    mocks.transaction.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError("conflict", {
      code: "P2034", clientVersion: "test",
    }));
    mocks.domainFindFirst.mockResolvedValue({ domain: "reseller-race-winner.nexadly.com" });
    expect(await reserveManagedResellerSubdomain(tenantId, actor)).toMatchObject({ hostname: "reseller-race-winner.nexadly.com" });
    expect(mocks.transaction).toHaveBeenCalledTimes(2);
    expect(mocks.domainCreateMany).not.toHaveBeenCalled();
  });

  it("preserves the canonical fallback during provisioning and switches only after all three live states", async () => {
    // The API gets only the opt-in; the DNS token stays with the worker.
    vi.stubEnv("MANAGED_RESELLER_DOMAINS_ENABLED", "true");
    mocks.domainFindFirst.mockResolvedValue({ domain: hostname, status: "LIVE", dnsStatus: "TXT_VERIFIED", sslStatus: "PENDING" });
    expect(await getManagedResellerSubdomain(tenantId)).toEqual({ hostname, status: "PROVISIONING", loginUrl: "https://login.nexadly.com/login" });
    mocks.domainFindFirst.mockResolvedValue({ domain: hostname, status: "LIVE", dnsStatus: "TXT_VERIFIED", sslStatus: "ACTIVE" });
    expect(await getManagedResellerSubdomain(tenantId)).toEqual({ hostname, status: "ACTIVE", loginUrl: `https://${hostname}/login` });
    vi.stubEnv("MANAGED_RESELLER_DOMAINS_ENABLED", "false");
    expect(await getManagedResellerSubdomain(tenantId)).toMatchObject({ status: "PENDING_INFRASTRUCTURE", loginUrl: "https://login.nexadly.com/login" });
  });
});

describe("managed reseller namespace", () => {
  it("reserves first-level reseller names and the dedicated partner hostname even without split configuration", () => {
    vi.stubEnv("NEXTEDLY_SPLIT_ORIGINS", "false");
    expect(() => assertUnmanagedHostname("partner.nexadly.com")).toThrow(/reserved/);
    expect(() => assertUnmanagedHostname("reseller-taken.nexadly.com")).toThrow(/reserved/);
    expect(() => assertUnmanagedHostname("reseller-taken.example.test")).not.toThrow();
    expect(() => assertUnmanagedHostname("external.nexadly.com")).not.toThrow();
  });

  it("keeps managed rows out of the manual lifecycle and leaves other domains alone", () => {
    expect(() => assertExternallyManagedDomain({ verificationToken: `${MANAGED_RESELLER_TOKEN_PREFIX}proof` })).toThrow(/managed/);
    expect(() => assertExternallyManagedDomain({ verificationToken: "ordinary-proof" })).not.toThrow();
  });

  it.each(["reseller-.nexadly.com", "reseller-admin.nexadly.com.example.test", "reseller-admin.foo.nexadly.com", "reseller-admin.nexadly.com:443", "reseller-.admin.nexadly.com", `reseller-${"a".repeat(55)}.nexadly.com`])("rejects noncanonical reserved host %s", (value) => {
    expect(isManagedResellerHostname(value)).toBe(false);
  });
});

describe("managed reseller DNS worker", () => {
  it("requires opt-in, a dedicated token and exact tunnel hostname", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    await expect(retryPendingManagedResellerDomains(now)).resolves.toEqual({ checked: 0, live: 0, failed: 0 });
    configure();
    vi.stubEnv("MANAGED_RESELLER_DNS_API_TOKEN", "");
    vi.stubEnv("CLOUDFLARE_API_TOKEN", "custom-hostnames-test-token");
    await retryPendingManagedResellerDomains(now);
    configure();
    vi.stubEnv("MANAGED_RESELLER_CNAME_TARGET", "whatsapp.nexadly.com");
    await retryPendingManagedResellerDomains(now);
    expect(fetch).not.toHaveBeenCalled();
    expect(mocks.domainFindMany).not.toHaveBeenCalled();
  });

  it("claims an eligible reservation, creates only its proxied CNAME and verifies the HTTPS route before activation", async () => {
    configure();
    const fetch = vi.fn().mockResolvedValueOnce(records([]))
      .mockResolvedValueOnce(Response.json({ success: true, result: existing }))
      .mockResolvedValueOnce(records([existing])).mockResolvedValueOnce(ready());
    vi.stubGlobal("fetch", fetch);
    expect(await retryPendingManagedResellerDomains(now)).toEqual({ checked: 1, live: 1, failed: 0 });
    const where = mocks.domainFindMany.mock.calls[0][0].where;
    expect(where).toMatchObject({ partnerTenantId: null, portalType: "PARTNER", verificationToken: { startsWith: MANAGED_RESELLER_TOKEN_PREFIX },
      tenant: { status: "ACTIVE", partnerModel: "RESELLER", partnerTier: { is: { isActive: true, whiteLabel: false } } } });
    expect(mocks.domainUpdateMany.mock.calls[0][0]).toMatchObject({ where: { ...where, id: row.id, domain: hostname, tenantId, updatedAt: row.updatedAt }, data: { lastCheckedAt: now } });
    const base = `https://api.cloudflare.com/client/v4/zones/${zoneId}/dns_records`;
    expect(fetch.mock.calls[0][0]).toBe(`${base}?name.exact=${hostname}&per_page=2`);
    expect(fetch.mock.calls[1]).toEqual([base, expect.objectContaining({ method: "POST", redirect: "error", body: JSON.stringify({ name: hostname, content: target, type: "CNAME", proxied: true, ttl: 1 }) })]);
    expect(fetch.mock.calls[3]).toEqual([`https://${hostname}/_nexaflow/managed-reseller-ready`, expect.objectContaining({ method: "GET", redirect: "error" })]);
    expect(fetch.mock.calls[3][1]).not.toHaveProperty("headers");
    expect(mocks.domainUpdateMany.mock.calls[1][0]).toMatchObject({ where: { id: row.id, tenantId, domain: hostname, lastCheckedAt: now },
      data: { status: "LIVE", dnsStatus: "TXT_VERIFIED", sslStatus: "ACTIVE", cnameValue: target, lastError: null } });
    expect(mocks.auditCreate).toHaveBeenCalledTimes(1);
    expect(mocks.auditCreate.mock.calls[0][0].data).toMatchObject({ userId: actor.userId, newValues: expect.stringContaining('"automated":true') });
  });

  it("never writes over a conflicting DNS record", async () => {
    configure();
    const fetch = vi.fn().mockResolvedValueOnce(records([{ ...existing, proxied: false }]));
    vi.stubGlobal("fetch", fetch);
    expect(await retryPendingManagedResellerDomains(now)).toEqual({ checked: 1, live: 0, failed: 1 });
    expect(fetch.mock.calls.map(([, init]) => init.method)).toEqual(["GET"]);
    expect(mocks.domainUpdateMany.mock.calls[1][0].data).toMatchObject({ status: "PENDING_DNS", lastError: expect.stringContaining("conflicts") });
  });

  it("reuses an exact record after a create race and does not activate on a generic HTTPS response", async () => {
    configure();
    const fetch = vi.fn().mockResolvedValueOnce(records([]))
      .mockResolvedValueOnce(new Response(null, { status: 409 }))
      .mockResolvedValueOnce(records([existing])).mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetch);
    expect(await retryPendingManagedResellerDomains(now)).toEqual({ checked: 1, live: 0, failed: 0 });
    expect(fetch.mock.calls.map(([, init]) => init.method)).toEqual(["GET", "POST", "GET", "GET"]);
    expect(mocks.domainUpdateMany.mock.calls[1][0].data).toMatchObject({ status: "SSL_PENDING", sslStatus: "PENDING", dnsStatus: "CNAME_FOUND" });
  });

  it("persists live status for an older reservation that has no valid audit actor", async () => {
    configure();
    mocks.auditFindFirst.mockResolvedValueOnce(null);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(records([existing])).mockResolvedValueOnce(ready()));
    await expect(retryPendingManagedResellerDomains(now)).resolves.toEqual({ checked: 1, live: 1, failed: 0 });
    expect(mocks.auditCreate).not.toHaveBeenCalled();
  });

  it("audits a partially active legacy row when the HTTPS proof completes its activation", async () => {
    configure();
    mocks.domainFindMany.mockResolvedValueOnce([{ ...row, status: "LIVE" }]);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(records([existing])).mockResolvedValueOnce(ready()));
    await expect(retryPendingManagedResellerDomains(now)).resolves.toEqual({ checked: 1, live: 1, failed: 0 });
    expect(mocks.auditFindFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { tenantId, resource: "ManagedResellerSubdomain", action: "CREATE", resourceId: hostname },
    }));
    expect(mocks.auditCreate).toHaveBeenCalledTimes(1);
  });

  it("cannot provision an invalid stored hostname or one claimed by another worker", async () => {
    configure();
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    mocks.domainFindMany.mockResolvedValueOnce([{ ...row, domain: "reseller-forged.nested.nexadly.com" }]);
    await retryPendingManagedResellerDomains(now);
    mocks.domainUpdateMany.mockResolvedValueOnce({ count: 0 });
    await expect(retryPendingManagedResellerDomains(now)).resolves.toEqual({ checked: 0, live: 0, failed: 0 });
    expect(fetch).not.toHaveBeenCalled();
  });
});
