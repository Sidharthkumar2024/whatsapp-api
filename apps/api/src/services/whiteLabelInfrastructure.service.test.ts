import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  tenantFindFirst: vi.fn(),
  configFindUnique: vi.fn(),
  configUpsert: vi.fn(),
  configUpdate: vi.fn(),
  domainFindFirst: vi.fn(),
  repairCreate: vi.fn(),
  repairUpdate: vi.fn(),
  checkDomain: vi.fn(),
  audit: vi.fn(),
  encryptToken: vi.fn((value: string) => `encrypted:${value}`),
  decryptToken: vi.fn((value: string | null) => value?.replace("encrypted:", "") ?? null),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    tenant: { findFirst: mocks.tenantFindFirst },
    domain: { findFirst: mocks.domainFindFirst },
    whiteLabelInfrastructureConfig: {
      findUnique: mocks.configFindUnique,
      upsert: mocks.configUpsert,
      update: mocks.configUpdate,
    },
    whiteLabelRemediationRun: { create: mocks.repairCreate, update: mocks.repairUpdate },
  },
  Prisma: {},
  TenantType: { WHITE_LABEL: "WHITE_LABEL" },
  WhiteLabelRemediationStatus: {
    RUNNING: "RUNNING",
    SUCCEEDED: "SUCCEEDED",
    FAILED: "FAILED",
  },
}));
vi.mock("../lib/tokenCrypto", () => ({
  encryptToken: mocks.encryptToken,
  decryptTokenIfNeeded: mocks.decryptToken,
}));
vi.mock("./domain.service", async (importOriginal) => ({
  ...await importOriginal<typeof import("./domain.service")>(),
  checkDomain: mocks.checkDomain,
}));
vi.mock("./emailDomain.service", () => ({ verifyAndPersistEmailDomain: vi.fn() }));
vi.mock("./audit.service", () => ({ logAudit: mocks.audit }));

import {
  __test__,
  applyWhiteLabelSetupDns,
  remediateWhiteLabelDomain,
  testWhiteLabelInfrastructureConnection,
  upsertWhiteLabelInfrastructureConfig,
} from "./whiteLabelInfrastructure.service";
import { buildDomainRecords } from "./domain.service";

function config(overrides: Record<string, unknown> = {}) {
  return {
    id: "infra_1",
    partnerTenantId: "partner_1",
    dnsProvider: "CLOUDFLARE",
    apiTokenEncrypted: "encrypted:token-1234567890",
    zoneId: "zone_1",
    autoRemediation: true,
    emailSpfInclude: "include:_spf.resend.com",
    emailDkimSelector: "resend",
    emailDkimValue: "v=DKIM1; p=abc",
    emailDmarcPolicy: "none",
    lastTestedAt: null,
    lastError: null,
    updatedById: "owner",
    createdAt: new Date("2026-08-01T00:00:00.000Z"),
    updatedAt: new Date("2026-08-28T00:00:00.000Z"),
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.tenantFindFirst.mockResolvedValue({ id: "partner_1" });
  mocks.configFindUnique.mockResolvedValue(null);
  mocks.configUpsert.mockResolvedValue(config());
  mocks.configUpdate.mockResolvedValue(config());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("SPF remediation", () => {
  it("creates a safe SPF record when none exists", () => {
    expect(__test__.mergeSpf(undefined, "include:_spf.resend.com")).toBe(
      "v=spf1 include:_spf.resend.com ~all",
    );
  });

  it("merges before the existing terminal and stays idempotent", () => {
    const merged = __test__.mergeSpf(
      "v=spf1 include:sendgrid.net -all",
      "include:_spf.resend.com",
    );
    expect(merged).toBe(
      "v=spf1 include:sendgrid.net include:_spf.resend.com -all",
    );
    expect(__test__.mergeSpf(merged, "include:_spf.resend.com")).toBe(merged);
  });
});

describe("advanced domain repair", () => {
  const domain = {
    id: "domain_1", status: "LIVE", cnameHost: "app.example.test", cnameValue: "app.nexaflow.test",
    txtHost: "_verify.app.example.test", txtValue: "nexaflow-verify=current",
    tenant: { id: "tenant_1", emailFromAddress: "email@example.test" },
  };

  it("updates matching records and preserves unrelated TXT and DMARC tags", async () => {
    mocks.configFindUnique.mockResolvedValue(config());
    mocks.domainFindFirst.mockResolvedValue(domain);
    mocks.repairCreate.mockResolvedValue({ id: "repair_1" });
    mocks.repairUpdate.mockResolvedValue({ id: "repair_1", status: "SUCCEEDED" });
    mocks.checkDomain.mockResolvedValue({ status: "LIVE" });
    const record = (id: string, type: string, name: string, content: string) => ({ id, type, name, content });
    const fetchMock = vi.fn(async (value: string, init?: RequestInit) => {
      const url = new URL(value);
      let result: unknown = { id: "updated" };
      if (init?.method === "GET") {
        const name = url.searchParams.get("name.exact")!;
        const type = url.searchParams.get("type")!;
        const rows: Record<string, unknown[]> = {
          [domain.cnameHost]: [record("cname", type, name, domain.cnameValue)],
          [domain.txtHost]: [
            record("other-proof", type, name, '"google-verification=one"'),
            record("owner-proof", type, name, '"nexaflow-verify=old"'),
          ],
          "example.test": [
            record("other-apex", type, name, '"service-verification=two"'),
            record("spf", type, name, '"v=spf1 include:other.test -all"'),
          ],
          "resend._domainkey.example.test": [record("dkim", type, name, '"v=DKIM1; p=abc"')],
          "_dmarc.example.test": [
            record("other-dmarc", type, name, '"verification=three"'),
            record("dmarc", type, name, '"v=DMARC1; p=reject; rua=mailto:report@example.test;"'),
          ],
        };
        result = rows[name] ?? [];
      }
      return new Response(JSON.stringify({ success: true, result }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(remediateWhiteLabelDomain({ domainId: domain.id, partnerTenantId: "partner_1" }))
      .resolves.toMatchObject({ status: "SUCCEEDED" });
    const writes = fetchMock.mock.calls.filter(([, init]) => init?.method !== "GET");
    expect(writes.map(([url, init]) => [url.split("/").pop(), init?.method, JSON.parse(String(init?.body)).content])).toEqual([
      ["owner-proof", "PATCH", '"nexaflow-verify=current"'],
      ["spf", "PATCH", '"v=spf1 include:other.test include:_spf.resend.com -all"'],
      ["dmarc", "PATCH", '"v=DMARC1; p=none; rua=mailto:report@example.test;"'],
    ]);
  });

  it("refuses suspended domains before contacting Cloudflare", async () => {
    mocks.configFindUnique.mockResolvedValue(config());
    mocks.domainFindFirst.mockResolvedValue({ ...domain, status: "SUSPENDED" });
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(remediateWhiteLabelDomain({ domainId: domain.id, partnerTenantId: "partner_1" }))
      .rejects.toThrow("Reactivate the domain");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(mocks.repairCreate).not.toHaveBeenCalled();
  });
});

describe("infrastructure connection", () => {
  it("encrypts credentials and never returns secret material", async () => {
    const result = await upsertWhiteLabelInfrastructureConfig({
      partnerTenantId: "partner_1",
      actorUserId: "owner",
      zoneId: "zone_1",
      apiToken: "token-1234567890",
      autoRemediation: true,
      emailSpfInclude: "include:_spf.resend.com",
      emailDkimSelector: "resend",
      emailDkimValue: "v=DKIM1; p=abc",
      emailDmarcPolicy: "none",
    });
    expect(mocks.encryptToken).toHaveBeenCalledWith("token-1234567890");
    expect(mocks.configUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          apiTokenEncrypted: "encrypted:token-1234567890",
        }),
      }),
    );
    expect(result).toMatchObject({ hasApiToken: true, hasEmailDkimValue: true });
    expect(JSON.stringify(result)).not.toContain("token-1234567890");
    expect(JSON.stringify(result)).not.toContain("v=DKIM1");
  });

  it("tests the fixed Cloudflare zone endpoint with the decrypted token", async () => {
    mocks.configFindUnique.mockResolvedValue(config());
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          success: true,
          result: { id: "zone_1", name: "example.com", status: "active" },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);
    await expect(
      testWhiteLabelInfrastructureConnection("partner_1"),
    ).resolves.toEqual({
      connected: true,
      zone: { id: "zone_1", name: "example.com", status: "active" },
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.cloudflare.com/client/v4/zones/zone_1",
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: "Bearer token-1234567890",
        }),
      }),
    );
  });
});

describe("white-label setup DNS", () => {
  const zoneId = "1".repeat(32);
  const hostname = "panel.example.com";
  const zone = { id: zoneId, name: "example.com", status: "active", type: "full" };
  const portal = { ...buildDomainRecords(hostname, "CUSTOMER", "v".repeat(24)), status: "PENDING_DNS" };
  const input = { partnerTenantId: "partner_1", domainId: "portal_1", actorUserId: "owner" };
  const ownershipRecord = { id: "verification", name: portal.txtHost, type: "TXT", content: `"${portal.txtValue}"` };
  const portalRecord = { id: "portal", name: portal.cnameHost, type: "CNAME", content: `${portal.cnameValue.toUpperCase()}.`, proxied: false };
  const ok = (result: unknown) => Response.json({ success: true, result });

  function mockCloudflare(initial: Array<Record<string, unknown>> = [], zoneDetails = zone) {
    const records = [...initial];
    const writes: Array<Record<string, unknown>> = [];
    const provider = vi.fn(async (url: string, init: RequestInit) => {
      const target = new URL(url);
      if (target.pathname === `/client/v4/zones/${zoneId}`) return ok(zoneDetails);
      if (target.pathname !== `/client/v4/zones/${zoneId}/dns_records`) throw new Error("Unexpected endpoint");
      if (init.method === "GET") return ok(records.filter(({ name }) => name === target.searchParams.get("name.exact")));
      if (init.method !== "POST") throw new Error("Unexpected DNS update");
      const created = JSON.parse(String(init.body));
      writes.push(created);
      records.push(created);
      return ok(created);
    });
    vi.stubGlobal("fetch", provider);
    return { provider, records, writes };
  }

  beforeEach(() => {
    mocks.domainFindFirst.mockResolvedValue(portal);
    mocks.configFindUnique.mockResolvedValue(config({ zoneId }));
  });

  it("adds only the missing portal records and preserves unrelated TXT on retries", async () => {
    const unrelated = { id: "unrelated", name: portal.txtHost, type: "TXT", content: "site-ownership=unrelated" };
    const { provider, records, writes } = mockCloudflare([unrelated]);
    await expect(applyWhiteLabelSetupDns(input)).resolves.toEqual({ status: "configured", recordsCreated: 2 });
    expect(mocks.domainFindFirst).toHaveBeenCalledWith(expect.objectContaining({ where: {
      id: input.domainId, tenantId: input.partnerTenantId, portalType: "CUSTOMER", tenant: { type: "WHITE_LABEL", status: "ACTIVE" },
    } }));
    expect(writes).toEqual([
      { type: "TXT", name: portal.txtHost, content: `"${portal.txtValue}"`, ttl: 1 },
      { type: "CNAME", name: hostname, content: portal.cnameValue, ttl: 1, proxied: false },
    ]);
    expect(records[0]).toEqual(unrelated);
    await expect(applyWhiteLabelSetupDns(input)).resolves.toEqual({ status: "configured", recordsCreated: 0 });
    expect(writes).toHaveLength(2);
    expect(provider.mock.calls.some(([, request]) => request.method === "PUT" || request.method === "DELETE")).toBe(false);
    expect(mocks.audit).toHaveBeenLastCalledWith(expect.objectContaining({ tenantId: input.partnerTenantId, userId: input.actorUserId, newValues: { status: "configured", recordsCreated: 0 } }));
  });

  it.each([
    { ...portalRecord, content: "another.example.com" },
    { ...portalRecord, proxied: true },
    { name: portal.cnameHost, type: "A", content: "192.0.2.1" },
    { ...ownershipRecord, content: "nexaflow-verify=another-tenant" },
  ])("skips all DNS writes on an existing conflict ($type)", async (existing) => {
    const { writes } = mockCloudflare([existing]);
    await expect(applyWhiteLabelSetupDns(input)).resolves.toMatchObject({ status: "conflict" });
    expect(writes).toEqual([]);
  });

  it.each([{ ...zone, name: "ample.com" }, { ...zone, status: "pending" }, { ...zone, id: "different" }])("requires an active exact zone ($name, $status)", async (zoneDetails) => {
    const { provider, writes } = mockCloudflare([], zoneDetails);
    await expect(applyWhiteLabelSetupDns(input)).resolves.toMatchObject({ status: "conflict" });
    expect(writes).toEqual([]);
    expect(provider).toHaveBeenCalledTimes(1);
  });

  it("leaves suspended, malformed and disabled configurations without provider calls", async () => {
    const { provider } = mockCloudflare();
    mocks.domainFindFirst.mockResolvedValueOnce({ ...portal, status: "SUSPENDED" });
    await expect(applyWhiteLabelSetupDns(input)).resolves.toMatchObject({ status: "conflict" });
    mocks.domainFindFirst.mockResolvedValueOnce({ ...portal, txtHost: "_dmarc.example.com" });
    await expect(applyWhiteLabelSetupDns(input)).resolves.toMatchObject({ status: "conflict" });
    mocks.configFindUnique.mockResolvedValueOnce(config({ zoneId, autoRemediation: false }));
    await expect(applyWhiteLabelSetupDns(input)).resolves.toMatchObject({ status: "skipped" });
    mocks.domainFindFirst.mockResolvedValueOnce(null);
    await expect(applyWhiteLabelSetupDns(input)).rejects.toMatchObject({ statusCode: 404 });
    expect(provider).not.toHaveBeenCalled();
  });

  it("does not write into the parent Cloudflare zone for a delegated subdomain", async () => {
    const nested = buildDomainRecords("portal.customers.example.com", "CUSTOMER", "v".repeat(24));
    mocks.domainFindFirst.mockResolvedValue({ ...nested, status: "PENDING_DNS" });
    const { writes } = mockCloudflare([{ name: "customers.example.com", type: "NS", content: "ns.provider.example" }]);
    await expect(applyWhiteLabelSetupDns(input)).resolves.toMatchObject({ status: "conflict", reason: expect.stringContaining("delegated") });
    expect(writes).toEqual([]);
  });

  it("keeps a successful ownership record and retries only the failed portal record", async () => {
    const { provider, writes } = mockCloudflare([ownershipRecord]);
    provider.mockImplementationOnce(async () => ok(zone))
      .mockImplementationOnce(async () => ok([]))
      .mockImplementationOnce(async () => ok([]))
      .mockImplementationOnce(async () => ok(ownershipRecord))
      .mockImplementationOnce(async () => Response.json({ success: false }, { status: 503 }))
      .mockImplementationOnce(async () => ok([]));
    await expect(applyWhiteLabelSetupDns(input)).resolves.toMatchObject({ status: "conflict" });
    expect(mocks.audit).toHaveBeenLastCalledWith(expect.objectContaining({ newValues: expect.objectContaining({ recordsCreated: 1 }) }));
    await expect(applyWhiteLabelSetupDns(input)).resolves.toEqual({ status: "configured", recordsCreated: 1 });
    expect(writes).toEqual([{ type: "CNAME", name: hostname, content: portal.cnameValue, ttl: 1, proxied: false }]);
  });

  it("accepts a concurrent create only if the exact DNS record is present", async () => {
    const { provider, writes } = mockCloudflare([ownershipRecord]);
    provider.mockImplementationOnce(async () => ok(zone))
      .mockImplementationOnce(async () => ok([ownershipRecord]))
      .mockImplementationOnce(async () => ok([]))
      .mockImplementationOnce(async () => Response.json({ success: false }, { status: 409 }))
      .mockImplementationOnce(async () => ok([portalRecord]));
    await expect(applyWhiteLabelSetupDns(input)).resolves.toEqual({ status: "configured", recordsCreated: 0 });
    expect(provider.mock.calls.filter(([, request]) => request.method === "POST")).toHaveLength(1);
    expect(writes).toHaveLength(0);
  });
});
