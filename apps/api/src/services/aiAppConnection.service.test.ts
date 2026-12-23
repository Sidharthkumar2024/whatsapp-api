import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ client: vi.fn(), create: vi.fn(), find: vi.fn(), updateMany: vi.fn(), user: vi.fn(), features: vi.fn() }));
vi.mock("@nexaflow/db", () => ({ prisma: {
  aiAppClient: { findUnique: m.client }, aiAppConnection: { create: m.create, findUnique: m.find, updateMany: m.updateMany }, user: { findFirst: m.user },
} }));
vi.mock("./platformSettings.service", () => ({ getApiUrl: async () => "https://api.example.test/" }));
vi.mock("./features.service", () => ({ getTenantFeatures: m.features }));

import { approveAiApp, authenticateAiApp, exchangeCode, mcpResourceUrl, redirectUriAllowed, refreshConnection, validRedirectUri } from "./aiAppConnection.service";

const sha = (value: string) => createHash("sha256").update(value).digest("hex");
const verifier = "v".repeat(43);
const challenge = createHash("sha256").update(verifier).digest("base64url");
const redirectUri = "https://claude.ai/api/mcp/auth_callback";
const row = {
  id: "c1", tenantId: "t1", userId: "u1", clientId: "app_1", appName: "Claude", scopes: ["read"], revokedAt: null, lastUsedAt: new Date(),
  codeHash: sha("code"), codeChallenge: challenge, codeRedirectUri: redirectUri, codeExpiresAt: new Date(Date.now() + 60_000),
  accessExpiresAt: new Date(Date.now() + 60_000), refreshExpiresAt: new Date(Date.now() + 60_000),
};

beforeEach(() => {
  vi.resetAllMocks();
  m.updateMany.mockResolvedValue({ count: 1 });
  m.features.mockResolvedValue({ developerPortal: true });
  m.user.mockResolvedValue({ tenant: { status: "ACTIVE", parentTenant: null } });
});

describe("redirect addresses", () => {
  it("accepts https and this computer only", () => {
    expect(validRedirectUri(redirectUri)).toBe(true);
    expect(validRedirectUri("http://localhost:4000/cb")).toBe(true);
    for (const bad of ["http://evil.test/cb", "javascript:alert(1)", "https://a.test/cb#x", "https://u:p@a.test/", "nope"]) expect(validRedirectUri(bad)).toBe(false);
  });
  it("matches exactly, except the port on this computer", () => {
    expect(redirectUriAllowed([redirectUri], redirectUri)).toBe(true);
    expect(redirectUriAllowed([redirectUri], `${redirectUri}/x`)).toBe(false);
    expect(redirectUriAllowed(["http://localhost/cb"], "http://localhost:51234/cb")).toBe(true);
    expect(redirectUriAllowed(["http://localhost/cb"], "http://localhost:51234/other")).toBe(false);
  });
});

describe("connecting", () => {
  it("stores only a hash of the code and always includes read", async () => {
    m.client.mockResolvedValue({ id: "app_1", name: "Claude", redirectUris: [redirectUri] });
    m.create.mockImplementation(async ({ data }) => ({ id: "c1", ...data }));
    const { redirectTo } = await approveAiApp({ tenantId: "t1", userId: "u1", clientId: "app_1", redirectUri, codeChallenge: challenge, scopes: ["send"], state: "s1" });
    const url = new URL(redirectTo); const data = m.create.mock.calls[0][0].data;
    expect(url.searchParams.get("state")).toBe("s1");
    expect(data.codeHash).toBe(sha(url.searchParams.get("code")!));
    expect(data.scopes).toEqual(["read", "send"]);
  });
  it("refuses an address the app did not register", async () => {
    m.client.mockResolvedValue({ id: "app_1", name: "Claude", redirectUris: [redirectUri] });
    await expect(approveAiApp({ tenantId: "t1", userId: "u1", clientId: "app_1", redirectUri: "https://evil.test/cb", codeChallenge: challenge, scopes: [] })).rejects.toMatchObject({ statusCode: 400 });
    expect(m.create).not.toHaveBeenCalled();
  });
  it("exchanges a code once, with the right verifier, app and address", async () => {
    m.find.mockResolvedValue(row);
    const input = { code: "code", clientId: "app_1", redirectUri, verifier };
    await expect(exchangeCode(input)).resolves.toMatchObject({ token_type: "Bearer", scope: "read" });
    for (const wrong of [{ verifier: "x".repeat(43) }, { clientId: "app_2" }, { redirectUri: "https://claude.ai/other" }]) {
      await expect(exchangeCode({ ...input, ...wrong })).rejects.toMatchObject({ code: "invalid_grant" });
    }
    m.updateMany.mockResolvedValue({ count: 0 });
    await expect(exchangeCode(input)).rejects.toMatchObject({ code: "invalid_grant" });
    m.find.mockResolvedValue({ ...row, codeExpiresAt: new Date(Date.now() - 1) });
    await expect(exchangeCode(input)).rejects.toMatchObject({ code: "invalid_grant" });
  });
  it("ends the connection when an old refresh token is used again later", async () => {
    m.find.mockResolvedValue(null);
    await expect(refreshConnection({ refreshToken: "old", clientId: "app_1" })).rejects.toMatchObject({ code: "invalid_grant" });
    expect(m.updateMany.mock.calls[0][0]).toMatchObject({ where: { previousRefresh: sha("old"), revokedAt: null }, data: { revokedAt: expect.any(Date) } });
  });
});

describe("using a connection", () => {
  it("binds the caller to the approved account", async () => {
    m.find.mockResolvedValue({ ...row, scopes: ["read", "send"] });
    await expect(authenticateAiApp("token")).resolves.toEqual({ connectionId: "c1", tenantId: "t1", userId: "u1", appName: "Claude", canSend: true });
    expect(m.user.mock.calls[0][0].where).toEqual({ id: "u1", tenantId: "t1", status: "ACTIVE", role: "BUSINESS_ADMIN" });
  });
  it("stops when revoked, expired, or the approver is no longer an admin", async () => {
    for (const change of [{ revokedAt: new Date() }, { accessExpiresAt: new Date(Date.now() - 1) }]) {
      m.find.mockResolvedValue({ ...row, ...change });
      await expect(authenticateAiApp("token")).rejects.toMatchObject({ status: 401 });
    }
    m.find.mockResolvedValue(row); m.user.mockResolvedValue(null);
    await expect(authenticateAiApp("token")).rejects.toMatchObject({ status: 401 });
  });
  it("cannot send while the provider's account is paused", async () => {
    m.find.mockResolvedValue({ ...row, scopes: ["read", "send"] });
    m.user.mockResolvedValue({ tenant: { status: "ACTIVE", parentTenant: { status: "SUSPENDED" } } });
    await expect(authenticateAiApp("token")).resolves.toMatchObject({ canSend: false });
  });
  it("names one address without a double slash", async () => expect(await mcpResourceUrl()).toBe("https://api.example.test/mcp"));
});
