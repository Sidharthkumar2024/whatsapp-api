import { beforeEach, expect, it, vi } from "vitest";
import { UserRole } from "@nexaflow/shared";
const m = vi.hoisted(() => ({ list: vi.fn(), reveal: vi.fn(), rotate: vi.fn(), remove: vi.fn(), providers: vi.fn(), test: vi.fn(), chat: vi.fn(), update: vi.fn(), audit: vi.fn() }));
vi.mock("../middleware/auth.ts", () => ({ requireAuth: (_req: unknown, _res: unknown, next: () => void) => next() }));
vi.mock("../services/secretVault.service.ts", () => ({
  deriveSecretContext: (role: string, tenantId: string) => ({ scope: role === "WHITE_LABEL_ADMIN" ? "PARTNER" : role === "SUPER_ADMIN" ? "PLATFORM" : "CUSTOMER", tenantId }),
  listSecrets: m.list, revealSecret: m.reveal, rotateSecret: m.rotate, deleteSecret: m.remove,
  createSecret: vi.fn(), getSecret: vi.fn(), testSecret: vi.fn(), updateSecret: vi.fn()
}));
vi.mock("../services/aiProviderHub.service.ts", () => ({
  deriveProviderContext: (role: string, tenantId: string) => ({ scope: role === "WHITE_LABEL_ADMIN" ? "PARTNER" : role === "SUPER_ADMIN" ? "PLATFORM" : "CUSTOMER", tenantId }),
  listProviders: m.providers, updateProvider: m.update, createProvider: vi.fn(), deleteProvider: vi.fn(), getProvider: vi.fn(), resolveProviderChain: vi.fn(), setDefaultProvider: vi.fn()
}));
vi.mock("../services/aiGateway.service.ts", () => ({ testProviderConnection: m.test, chatViaHub: m.chat, listProviderModels: vi.fn() }));
vi.mock("../services/audit.service.ts", () => ({ logAudit: m.audit, extractRequestMeta: () => ({}) }));
vi.mock("../services/aiProviderKeyLog.service.ts", () => ({ logKeyEvent: vi.fn(), listKeyEvents: vi.fn() }));
vi.mock("../services/aiCostManager.service.ts", () => ({ getAiUsageSummary: vi.fn(), recordAiUsage: vi.fn() }));
import vault from "./secret-vault.routes.ts";
import providers from "./ai-providers.routes.ts";
async function invoke(router: any, baseUrl: string, method: string, url: string, partnerRole: string | null = "OWNER", role: UserRole = UserRole.WHITE_LABEL_ADMIN, body: unknown = {}, impersonating = false) {
  return new Promise<{status: number; body: any}>((resolve, reject) => {
    let status = 200;
    const req = { method, url, originalUrl: baseUrl + url, baseUrl, path: url, query: {}, body, params: {}, headers: {}, userId: "member", tenantId: "partner", userRole: role, partnerRole, impersonating, get: () => undefined };
    const res = { status(code: number) { status = code; return this; }, json(body: unknown) { resolve({ status, body }); return this; }, set() { return this; }, setHeader() {} };
    router.handle(req, res, (error: any) => error ? resolve({status: error.statusCode ?? 500, body: {message: error.message}}) : reject(new Error("Route did not handle request")));
  });
}
beforeEach(() => {
  vi.clearAllMocks(); m.list.mockResolvedValue([{ id: "secret-id" }]); m.providers.mockResolvedValue([{ id: "provider-id" }]);
  m.reveal.mockResolvedValue({id: "secret-id", provider: "OPENAI", value: "synthetic-fixture-value"});
  m.test.mockResolvedValue({ok: true}); m.rotate.mockResolvedValue({id: "secret-id"}); m.remove.mockResolvedValue(undefined);
  m.chat.mockResolvedValue({model: "m", provider: "OPENAI", text: "OK", inputTokens: 1, outputTokens: 1});
  m.update.mockResolvedValue({id: "provider-id", provider: "OPENAI", label: "Owner provider"});
});
it.each(["STAFF", "ADMIN"])("partner %s cannot list/reveal/replace owner credentials or redirect their use", async partnerRole => {
  const cases = [
    [vault, "/api/v1/secret-vault", "GET", "/", {}],
    [vault, "/api/v1/secret-vault", "POST", "/secret-id/reveal", {}],
    [vault, "/api/v1/secret-vault", "POST", "/secret-id/rotate", {value: "replacement-fixture"}],
    [vault, "/api/v1/secret-vault", "DELETE", "/secret-id", {}],
    [providers, "/api/v1/ai-providers", "GET", "/", {}],
    [providers, "/api/v1/ai-providers", "POST", "/provider-id/test", {}],
    [providers, "/api/v1/ai-providers", "PATCH", "/provider-id", {baseUrl: "https://attacker.example.test"}],
    [providers, "/api/v1/ai-providers", "POST", "/chat", {prompt: "hello"}]
  ] as const;
  for (const [router, base, method, url, body] of cases) expect.soft((await invoke(router, base, method, url, partnerRole, UserRole.WHITE_LABEL_ADMIN, body)).status, method + " " + base + url).toBe(403);
  for (const sink of Object.values(m)) expect(sink).not.toHaveBeenCalled();
});
it.each(["OWNER", null])("partner %s retains list/reveal and provider tests", async role => {
  expect((await invoke(vault, "/api/v1/secret-vault", "GET", "/", role)).status).toBe(200);
  expect((await invoke(vault, "/api/v1/secret-vault", "POST", "/secret-id/reveal", role)).body.data.value).toBe("synthetic-fixture-value");
  expect((await invoke(providers, "/api/v1/ai-providers", "POST", "/provider-id/test", role)).status).toBe(200);
  expect(m.audit).toHaveBeenCalledWith(expect.objectContaining({action: "SECRET_REVEAL", tenantId: "partner"}));
});
it.each([UserRole.BUSINESS_ADMIN, UserRole.SUPER_ADMIN])("%s retains ordinary own-scope credential management", async role => {
  expect((await invoke(vault, "/api/v1/secret-vault", "GET", "/", "STAFF", role)).status).toBe(200);
  expect((await invoke(providers, "/api/v1/ai-providers", "POST", "/provider-id/test", "STAFF", role)).status).toBe(200);
});

it.each([
  [vault, "/api/v1/secret-vault", "POST", "/secret-id/reveal", {}],
  [vault, "/api/v1/secret-vault", "POST", "/secret-id/rotate", {value: "replacement-fixture"}],
  [vault, "/api/v1/secret-vault", "DELETE", "/secret-id", {}],
  [providers, "/api/v1/ai-providers", "PATCH", "/provider-id", {label: "Changed during support"}],
  [providers, "/api/v1/ai-providers", "POST", "/provider-id/test", {}],
] as const)("support cannot invoke credential management %s %s %s %s", async (router, base, method, url, body) => {
  expect((await invoke(router, base, method, url, "STAFF", UserRole.BUSINESS_ADMIN, body, true)).status).toBe(403);
  for (const sink of Object.values(m)) expect(sink).not.toHaveBeenCalled();
});

it("preserves support read-only credential status", async () => {
  expect((await invoke(vault, "/api/v1/secret-vault", "GET", "/", "STAFF", UserRole.BUSINESS_ADMIN, {}, true)).status).toBe(200);
  expect((await invoke(providers, "/api/v1/ai-providers", "GET", "/", "STAFF", UserRole.BUSINESS_ADMIN, {}, true)).status).toBe(200);
});
