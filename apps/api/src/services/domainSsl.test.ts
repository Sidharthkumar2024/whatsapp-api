// T-040: Cloudflare SSL provisioning — status mapping and the rule that
// provisioning only ever runs for ownership-verified domains.

import { describe, it, expect, vi, beforeEach } from "vitest";
import { DomainSslStatus, DomainStatus } from "@nexaflow/shared";

const mocks = vi.hoisted(() => ({
  domainFindUnique: vi.fn(),
  domainUpdate: vi.fn(),
  ensureCustomHostname: vi.fn(),
  isCloudflareConfigured: vi.fn(),
  resolveCname: vi.fn(),
  resolveTxt: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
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

import { checkDomain, mapCloudflareSslStatus } from "./domain.service";

describe("mapCloudflareSslStatus", () => {
  it("maps Cloudflare states onto the domain SSL enum", () => {
    expect(mapCloudflareSslStatus("active")).toBe(DomainSslStatus.ACTIVE);
    expect(mapCloudflareSslStatus("deleted")).toBe(DomainSslStatus.FAILED);
    expect(mapCloudflareSslStatus("pending_validation")).toBe(DomainSslStatus.PENDING);
    expect(mapCloudflareSslStatus("initializing")).toBe(DomainSslStatus.PENDING);
    expect(mapCloudflareSslStatus("something_new")).toBe(DomainSslStatus.PENDING);
  });
});

describe("checkDomain SSL gating", () => {
  const domainRow = {
    id: "dom-1",
    domain: "app.customer.com",
    status: "PENDING_DNS",
    cnameHost: "app.customer.com",
    cnameValue: "cname.nexaflow.ai",
    txtHost: "_nexaflow.app.customer.com",
    txtValue: "nf-verify-abc",
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.domainFindUnique.mockResolvedValue(domainRow);
    mocks.domainUpdate.mockImplementation(({ data }: { data: unknown }) =>
      Promise.resolve({ ...domainRow, ...(data as object) }),
    );
    mocks.isCloudflareConfigured.mockReturnValue(true);
  });

  it("never touches Cloudflare while ownership is unverified", async () => {
    mocks.resolveCname.mockRejectedValue(new Error("NXDOMAIN"));
    mocks.resolveTxt.mockRejectedValue(new Error("NXDOMAIN"));

    const updated = await checkDomain("dom-1");

    expect(mocks.ensureCustomHostname).not.toHaveBeenCalled();
    expect(updated.status).toBe(DomainStatus.PENDING_DNS);
    expect(updated.sslStatus).toBe(DomainSslStatus.PENDING);
  });

  it("goes LIVE only when Cloudflare reports the cert active", async () => {
    mocks.resolveCname.mockResolvedValue(["cname.nexaflow.ai"]);
    mocks.resolveTxt.mockResolvedValue([["nf-verify-abc"]]);
    mocks.ensureCustomHostname.mockResolvedValue({
      id: "ch-1",
      hostname: "app.customer.com",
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
      sslStatus: "pending_issuance",
    });

    const updated = await checkDomain("dom-1");

    expect(updated.status).toBe(DomainStatus.SSL_PENDING);
    expect(updated.sslStatus).toBe(DomainSslStatus.PENDING);
  });

  it("keeps PENDING (retryable) when the Cloudflare call itself fails", async () => {
    mocks.resolveCname.mockResolvedValue(["cname.nexaflow.ai"]);
    mocks.resolveTxt.mockResolvedValue([["nf-verify-abc"]]);
    mocks.ensureCustomHostname.mockRejectedValue(new Error("cf 500"));

    const updated = await checkDomain("dom-1");

    expect(updated.status).toBe(DomainStatus.SSL_PENDING);
    expect(updated.sslStatus).toBe(DomainSslStatus.PENDING);
  });
});
