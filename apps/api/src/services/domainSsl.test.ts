// T-040: Cloudflare SSL provisioning — status mapping and the rule that
// provisioning only ever runs for ownership-verified domains.

import { EventEmitter } from "node:events";
import { Prisma } from "@nexaflow/db";
import { afterEach, describe, it, expect, vi, beforeEach } from "vitest";
import { DomainPortalType, DomainSslStatus, DomainStatus } from "@nexaflow/shared";
import { MANAGED_RESELLER_TOKEN_PREFIX } from "../lib/resellerManagedHost";

const mocks = vi.hoisted(() => ({
  domainFindUnique: vi.fn(),
  domainUpdate: vi.fn(),
  ensureCustomHostname: vi.fn(),
  isCloudflareConfigured: vi.fn(),
  resolveCname: vi.fn(),
  resolveTxt: vi.fn(),
  resolvePublicWebhookDestination: vi.fn(),
  tlsConnect: vi.fn(),
}));

vi.mock("@nexaflow/db", async (original) => ({
  ...await original<typeof import("@nexaflow/db")>(),
  prisma: {
    domain: { findUnique: mocks.domainFindUnique, update: mocks.domainUpdate },
  },
}));
vi.mock("../lib/cloudflare", () => ({
  ensureCustomHostname: mocks.ensureCustomHostname,
  isCloudflareConfigured: mocks.isCloudflareConfigured,
}));
vi.mock("node:dns/promises", () => ({
  default: { resolveCname: mocks.resolveCname, resolveTxt: mocks.resolveTxt },
}));
vi.mock("../lib/ssrfGuard", () => ({ resolvePublicWebhookDestination: mocks.resolvePublicWebhookDestination }));
vi.mock("node:tls", () => ({ default: { connect: mocks.tlsConnect } }));

import { buildDomainRecords, checkDomain, mapCloudflareSslStatus, normalizeDomain } from "./domain.service";

afterEach(() => vi.unstubAllEnvs());

describe("white-label domain records", () => {
  it("preserves www, exact ownership records and the configured customer CNAME target", () => {
    vi.stubEnv("WHITELABEL_CUSTOMER_CNAME_TARGET", " WWW.Brands.Example.com. ");
    const domain = normalizeDomain(" https://WWW.customer.com./login ");
    expect(domain).toBe("www.customer.com");
    expect(buildDomainRecords(domain, DomainPortalType.CUSTOMER, "verify")).toMatchObject({
      domain, cnameHost: domain, cnameValue: "www.brands.example.com", txtHost: `_nexaflow_verify.${domain}`,
    });
    expect(buildDomainRecords(domain, DomainPortalType.PARTNER).cnameValue).toBe("www.brands.example.com");
  });

  it("keeps the default customer target when unset and rejects malformed or self-referencing settings", () => {
    vi.stubEnv("WHITELABEL_CUSTOMER_CNAME_TARGET", "");
    expect(buildDomainRecords("www.customer.com", DomainPortalType.CUSTOMER).cnameValue).toBe("customers.nexadly.com");
    for (const invalidTarget of ["https://example.com", "www.customer.com.", "127.0.0.1"]) {
      vi.stubEnv("WHITELABEL_CUSTOMER_CNAME_TARGET", invalidTarget);
      expect(() => buildDomainRecords("www.customer.com", DomainPortalType.CUSTOMER)).toThrow("CNAME target is invalid");
    }
  });
});

describe("mapCloudflareSslStatus", () => {
  it("maps Cloudflare states onto the domain SSL enum", () => {
    expect(mapCloudflareSslStatus({ hostnameStatus: "active", sslStatus: "active" })).toBe(DomainSslStatus.ACTIVE);
    expect(mapCloudflareSslStatus({ hostnameStatus: "blocked", sslStatus: "active" })).toBe(DomainSslStatus.FAILED);
    expect(mapCloudflareSslStatus({ hostnameStatus: "active", sslStatus: "deleted" })).toBe(DomainSslStatus.FAILED);
    expect(mapCloudflareSslStatus({ hostnameStatus: "pending", sslStatus: "active" })).toBe(DomainSslStatus.PENDING);
    expect(mapCloudflareSslStatus({ hostnameStatus: "active", sslStatus: "pending_validation" })).toBe(DomainSslStatus.PENDING);
    expect(mapCloudflareSslStatus({ hostnameStatus: "active", sslStatus: "something_new" })).toBe(DomainSslStatus.PENDING);
  });
});

describe("checkDomain SSL gating", () => {
  const domainRow = {
    id: "dom-1",
    tenantId: "tenant-1",
    domain: "app.customer.com",
    status: "PENDING_DNS",
    verificationToken: "customer-proof",
    cnameHost: "app.customer.com",
    cnameValue: "cname.nexaflow.ai",
    txtHost: "_nexaflow.app.customer.com",
    txtValue: "nf-verify-abc",
    updatedAt: new Date("2026-01-01T00:00:00Z"),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.domainFindUnique.mockResolvedValue(domainRow);
    mocks.domainUpdate.mockImplementation(({ data }: { data: unknown }) =>
      Promise.resolve({ ...domainRow, ...(data as object) }),
    );
    mocks.isCloudflareConfigured.mockReturnValue(true);
  });

  it("leaves a managed reseller reservation pending without DNS or TLS activity", async () => {
    mocks.domainFindUnique.mockResolvedValue({
      ...domainRow,
      domain: "reseller-studio.nexadly.com",
      verificationToken: `${MANAGED_RESELLER_TOKEN_PREFIX}proof`,
    });

    await expect(checkDomain("dom-1")).rejects.toThrow("managed by Nexadly");
    expect(mocks.resolveCname).not.toHaveBeenCalled();
    expect(mocks.resolveTxt).not.toHaveBeenCalled();
    expect(mocks.ensureCustomHostname).not.toHaveBeenCalled();
    expect(mocks.domainUpdate).not.toHaveBeenCalled();
  });

  it("never touches Cloudflare while ownership is unverified", async () => {
    mocks.resolveCname.mockRejectedValue(new Error("NXDOMAIN"));
    mocks.resolveTxt.mockRejectedValue(new Error("NXDOMAIN"));

    const updated = await checkDomain("dom-1");

    expect(mocks.ensureCustomHostname).not.toHaveBeenCalled();
    expect(mocks.tlsConnect).not.toHaveBeenCalled();
    expect(updated.status).toBe(DomainStatus.PENDING_DNS);
    expect(updated.sslStatus).toBe(DomainSslStatus.PENDING);
  });

  it("goes LIVE when Cloudflare reports both exact hostname and certificate active", async () => {
    mocks.resolveCname.mockResolvedValue(["cname.nexaflow.ai"]);
    mocks.resolveTxt.mockResolvedValue([["nf-verify-abc"]]);
    mocks.ensureCustomHostname.mockResolvedValue({
      id: "ch-1",
      hostname: "app.customer.com",
      hostnameStatus: "active",
      sslStatus: "active",
    });

    const updated = await checkDomain("dom-1");

    expect(mocks.ensureCustomHostname).toHaveBeenCalledWith("app.customer.com");
    expect(updated.status).toBe(DomainStatus.LIVE);
    expect(updated.sslStatus).toBe(DomainSslStatus.ACTIVE);
  });

  it("stays SSL_PENDING while Cloudflare is still issuing", async () => {
    mocks.resolveCname.mockResolvedValue(["cname.nexaflow.ai"]);
    mocks.resolveTxt.mockResolvedValue([["nf-verify-abc"]]);
    mocks.ensureCustomHostname.mockResolvedValue({
      id: "ch-1",
      hostname: "app.customer.com",
      hostnameStatus: "active",
      sslStatus: "pending_issuance",
    });

    const updated = await checkDomain("dom-1");

    expect(updated.status).toBe(DomainStatus.SSL_PENDING);
    expect(updated.sslStatus).toBe(DomainSslStatus.PENDING);
  });

  it.each([
    { id: "ch-1", hostname: "app.customer.com", hostnameStatus: "pending", sslStatus: "active" },
    { id: "ch-1", hostname: "www.app.customer.com", hostnameStatus: "active", sslStatus: "active" },
  ])("cannot promote a pending or mismatched Cloudflare hostname %o", async (cloudflare) => {
    mocks.resolveCname.mockResolvedValue(["CNAME.NEXAFLOW.AI."]);
    mocks.resolveTxt.mockResolvedValue([["nf-verify-", "abc"]]);
    mocks.ensureCustomHostname.mockResolvedValue(cloudflare);
    expect(await checkDomain("dom-1")).toMatchObject({ status: DomainStatus.SSL_PENDING, sslStatus: DomainSslStatus.PENDING });
    expect(mocks.tlsConnect).not.toHaveBeenCalled();
  });

  it("keeps PENDING (retryable) when the Cloudflare call itself fails", async () => {
    mocks.resolveCname.mockResolvedValue(["cname.nexaflow.ai"]);
    mocks.resolveTxt.mockResolvedValue([["nf-verify-abc"]]);
    mocks.ensureCustomHostname.mockRejectedValue(new Error("cf 500"));

    const updated = await checkDomain("dom-1");

    expect(updated.status).toBe(DomainStatus.SSL_PENDING);
    expect(updated.sslStatus).toBe(DomainSslStatus.PENDING);
    expect(mocks.tlsConnect).not.toHaveBeenCalled();
  });

  it.each([
    { event: "secureConnect", authorized: true, status: DomainStatus.LIVE },
    { event: "secureConnect", authorized: false, status: DomainStatus.SSL_PENDING },
    { event: "error", authorized: false, status: DomainStatus.SSL_PENDING },
  ])("requires an authorized TLS handshake on the pinned public address %o", async ({ event, authorized, status }) => {
    mocks.isCloudflareConfigured.mockReturnValue(false);
    mocks.resolveCname.mockResolvedValue(["cname.nexaflow.ai"]);
    mocks.resolveTxt.mockResolvedValue([["nf-verify-abc"]]);
    const lookup = vi.fn();
    mocks.resolvePublicWebhookDestination.mockResolvedValue({ lookup, url: new URL("https://cname.nexaflow.ai") });
    const socket = Object.assign(new EventEmitter(), { destroy: vi.fn(), authorized });
    mocks.tlsConnect.mockImplementation(() => {
      queueMicrotask(() => socket.emit(event, new Error("self-signed certificate")));
      return socket;
    });

    expect(await checkDomain("dom-1")).toMatchObject({ status });
    expect(mocks.ensureCustomHostname).not.toHaveBeenCalled();
    expect(mocks.resolvePublicWebhookDestination).toHaveBeenCalledWith("https://cname.nexaflow.ai", { signal: expect.any(AbortSignal) });
    expect(mocks.tlsConnect).toHaveBeenCalledWith({
      host: "cname.nexaflow.ai", servername: "app.customer.com", port: 443, lookup,
      rejectUnauthorized: true, minVersion: "TLSv1.2",
    });
    expect(socket.destroy).toHaveBeenCalledOnce();
  });

  it("rejects a DNS destination containing private addresses before opening a TLS socket", async () => {
    mocks.isCloudflareConfigured.mockReturnValue(false);
    mocks.resolveCname.mockResolvedValue(["cname.nexaflow.ai"]);
    mocks.resolveTxt.mockResolvedValue([["nf-verify-abc"]]);
    mocks.resolvePublicWebhookDestination.mockRejectedValue(new Error("only public IP addresses"));
    expect(await checkDomain("dom-1")).toMatchObject({ status: DomainStatus.SSL_PENDING, sslStatus: DomainSslStatus.PENDING });
    expect(mocks.tlsConnect).not.toHaveBeenCalled();
  });

  it("keeps a concurrent suspension when an earlier verification attempt finishes", async () => {
    mocks.resolveCname.mockResolvedValue(["cname.nexaflow.ai"]);
    mocks.resolveTxt.mockResolvedValue([["nf-verify-abc"]]);
    mocks.ensureCustomHostname.mockResolvedValue({ id: "ch-1", hostname: domainRow.domain, hostnameStatus: "active", sslStatus: "active" });
    const suspended = { ...domainRow, status: DomainStatus.SUSPENDED, updatedAt: new Date("2026-01-01T00:00:01Z") };
    mocks.domainFindUnique.mockResolvedValueOnce(domainRow).mockResolvedValueOnce(suspended);
    mocks.domainUpdate.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError("Domain changed", { code: "P2025", clientVersion: "test" }));

    expect(await checkDomain("dom-1")).toEqual(suspended);
    expect(mocks.domainUpdate).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: domainRow.id, tenantId: domainRow.tenantId, updatedAt: domainRow.updatedAt },
    }));
  });
});
