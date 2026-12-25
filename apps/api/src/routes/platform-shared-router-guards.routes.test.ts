import express, { type ErrorRequestHandler, type RequestHandler } from "express";
import type { Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import type { RequestWithAuth } from "../middleware/auth";

const m = vi.hoisted(() => ({
  provider: { list: vi.fn(), get: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn(), resolve: vi.fn(), setDefault: vi.fn() },
  vault: { list: vi.fn(), get: vi.fn(), create: vi.fn(), update: vi.fn(), rotate: vi.fn(), test: vi.fn(), reveal: vi.fn(), remove: vi.fn() },
  gateway: { chat: vi.fn(), models: vi.fn(), test: vi.fn() }, usage: vi.fn(), recordUsage: vi.fn(), audit: vi.fn(), keyLog: vi.fn(), activity: vi.fn(),
  domain: { list: vi.fn(), get: vi.fn(), create: vi.fn(), update: vi.fn(), updateMany: vi.fn(), remove: vi.fn(), check: vi.fn(), records: vi.fn(), build: vi.fn() },
  infra: { get: vi.fn(), save: vi.fn(), test: vi.fn(), remediate: vi.fn(), runs: vi.fn() }, tenantGet: vi.fn(), tenantFind: vi.fn(), transaction: vi.fn(),
}));
vi.mock("../middleware/auth", () => ({ requireAuth: ((req: RequestWithAuth, _res, next) => {
  if (!req.header("authorization")) return next(new ApiError(ErrorCodes.UNAUTHORIZED, 401, "Sign in required"));
  const role = req.header("test-role") ?? "SUPER_ADMIN", subrole = req.header("test-platform-role");
  Object.assign(req, { userId: "fixture-actor", userRole: role, tenantId: "cmownpartner00000000000001", platformRole: subrole === "legacy-null" ? null : subrole === "legacy-undefined" ? undefined : subrole ?? "OWNER", partnerRole: req.header("test-partner-role") ?? "OWNER", actorUserId: req.header("test-support-actor"), impersonating: req.header("test-impersonating") === "yes", customRole: req.header("test-trim-permission") ? { permissions: [] } : null });
  next();
}) satisfies RequestHandler }));
vi.mock("@nexaflow/db", async original => ({ ...await original<typeof import("@nexaflow/db")>(), prisma: { domain: { findMany: m.domain.list, findUnique: m.domain.get, create: m.domain.create, update: m.domain.update, updateMany: m.domain.updateMany, delete: m.domain.remove }, tenant: { findUnique: m.tenantGet, findFirst: m.tenantFind }, $transaction: m.transaction } }));
vi.mock("../services/aiProviderHub.service", async original => ({ ...await original<typeof import("../services/aiProviderHub.service")>(), listProviders: m.provider.list, getProvider: m.provider.get, createProvider: m.provider.create, updateProvider: m.provider.update, deleteProvider: m.provider.remove, resolveProviderChain: m.provider.resolve, setDefaultProvider: m.provider.setDefault }));
vi.mock("../services/secretVault.service", async original => ({ ...await original<typeof import("../services/secretVault.service")>(), listSecrets: m.vault.list, getSecret: m.vault.get, createSecret: m.vault.create, updateSecret: m.vault.update, deleteSecret: m.vault.remove, revealSecret: m.vault.reveal, rotateSecret: m.vault.rotate, testSecret: m.vault.test }));
vi.mock("../services/aiGateway.service", () => ({ chatViaHub: m.gateway.chat, listProviderModels: m.gateway.models, testProviderConnection: m.gateway.test }));
vi.mock("../services/aiCostManager.service", () => ({ getAiUsageSummary: m.usage, recordAiUsage: m.recordUsage }));
vi.mock("../services/audit.service", () => ({ logAudit: m.audit, extractRequestMeta: () => ({}) }));
vi.mock("../services/aiProviderKeyLog.service", () => ({ logKeyEvent: m.keyLog, listKeyEvents: m.activity }));
vi.mock("../services/domain.service", async original => ({ ...await original<typeof import("../services/domain.service")>(), checkDomain: m.domain.check, getDomainRecordInstructions: m.domain.records, buildDomainRecords: m.domain.build }));
vi.mock("../services/whiteLabelInfrastructure.service", () => ({ getWhiteLabelInfrastructureConfig: m.infra.get, upsertWhiteLabelInfrastructureConfig: m.infra.save, testWhiteLabelInfrastructureConnection: m.infra.test, remediateWhiteLabelDomain: m.infra.remediate, listWhiteLabelRemediationRuns: m.infra.runs }));
import providerRouter from "./ai-providers.routes";
import vaultRouter from "./secret-vault.routes";
import domainsRouter from "./domains.routes";

const own = "cmownpartner00000000000001", child = "cmchildtenant0000000000001", foreign = "cmforeigntenant00000000001";
const safeProvider = { id: "fixture-provider", provider: "OPENAI", kind: "TEXT", label: "Fixture provider", hasKey: true, scope: "PLATFORM" };
const safeSecret = { id: "fixture-secret", provider: "OPENAI", label: "Fixture secret", hasKey: true, scope: "PLATFORM" };
let domainTenant = own, paid = true;
function domain() { return { id: "fixture-domain", tenantId: domainTenant, partnerTenantId: domainTenant === child ? own : null, tenant: { parentTenantId: domainTenant === child ? own : null }, domain: "fixture.example.test", portalType: "CUSTOMER", verificationToken: "dummy-dns-proof", isPrimary: false, status: "PENDING_DNS" }; }
let server: Server, origin: string;
const signed = { Authorization: "Bearer local-fixture", "Content-Type": "application/json" };
beforeAll(async () => {
  const app = express(); app.use(express.json());
  app.use("/api/v1/ai-providers", providerRouter); app.use("/api/v1/secret-vault", vaultRouter); app.use("/api/v1/domains", domainsRouter);
  const errors: ErrorRequestHandler = (error, _req, res, _next) => res.status(error.statusCode ?? 400).json({ success: false, error: { message: error instanceof ApiError ? error.message : "Invalid request" } }); app.use(errors);
  server = app.listen(0, "127.0.0.1"); await new Promise<void>(resolve => server.once("listening", resolve)); origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
afterAll(() => new Promise<void>(resolve => server.close(() => resolve())));
beforeEach(() => {
  vi.clearAllMocks(); paid = true; domainTenant = own;
  m.provider.list.mockResolvedValue([safeProvider]); m.provider.get.mockResolvedValue(safeProvider); m.provider.create.mockResolvedValue(safeProvider); m.provider.update.mockResolvedValue(safeProvider); m.provider.remove.mockResolvedValue(undefined); m.provider.resolve.mockResolvedValue([]); m.provider.setDefault.mockResolvedValue(safeProvider);
  m.vault.list.mockResolvedValue([safeSecret]); m.vault.get.mockResolvedValue(safeSecret); m.vault.create.mockResolvedValue(safeSecret); m.vault.update.mockResolvedValue(safeSecret); m.vault.rotate.mockResolvedValue(safeSecret); m.vault.test.mockResolvedValue({ ok: true }); m.vault.remove.mockResolvedValue(undefined); m.vault.reveal.mockResolvedValue({ ...safeSecret, value: "dummy-local-reveal-only" });
  m.gateway.chat.mockResolvedValue({ provider: "OPENAI", model: "fixture-model", text: "Fixture completion", inputTokens: 1, outputTokens: 1 }); m.gateway.models.mockResolvedValue(["fixture-model"]); m.gateway.test.mockResolvedValue({ ok: true }); m.usage.mockResolvedValue({ totalEvents: 0 }); m.recordUsage.mockResolvedValue(undefined); m.audit.mockResolvedValue(undefined); m.keyLog.mockResolvedValue(undefined); m.activity.mockResolvedValue([]);
  m.domain.list.mockResolvedValue([]); m.domain.get.mockImplementation(async ({ where }: { where: { domain?: string } }) => where.domain ? null : domain()); m.domain.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ ...domain(), ...data })); m.domain.update.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ ...domain(), ...data })); m.domain.updateMany.mockResolvedValue({ count: 1 }); m.domain.remove.mockResolvedValue(undefined); m.domain.check.mockImplementation(async () => domain()); m.domain.records.mockReturnValue([]); m.domain.build.mockImplementation((value: string, portalType: string) => ({ domain: value, portalType, verificationToken: "dummy-proof", cnameHost: "chat", cnameValue: "fixture-target.test", txtHost: "_proof", txtValue: "dummy-proof" }));
  m.infra.get.mockResolvedValue({ id: "fixture-infra", hasApiToken: true }); m.infra.save.mockResolvedValue({ id: "fixture-infra", hasApiToken: true }); m.infra.test.mockResolvedValue({ ok: true }); m.infra.remediate.mockResolvedValue({ id: "fixture-run", status: "SUCCEEDED", action: "CHECK" }); m.infra.runs.mockResolvedValue([]);
  m.tenantGet.mockResolvedValue({ id: child, type: "BUSINESS", parentTenant: { type: "WHITE_LABEL" } }); m.tenantFind.mockImplementation(async ({ where }: { where: { type?: string; id?: string; parentTenantId?: string } }) => where.type === "WHITE_LABEL" ? { partnerFirstTermPaymentRequired: true, partnerTierPaidUntil: paid ? new Date("2027-01-01") : null } : where.id === child && where.parentTenantId === own ? { id: child } : null);
  m.transaction.mockImplementation(async callback => callback({ domain: { create: m.domain.create, update: m.domain.update, updateMany: m.domain.updateMany } }));
});
const mutations = [
  { method: "POST", path: "/api/v1/ai-providers", body: { provider: "OPENAI", label: "Fixture" } },
  { method: "POST", path: "/api/v1/ai-providers/chat", body: { prompt: "Fixture prompt" } },
  { method: "POST", path: "/api/v1/ai-providers/models", body: { provider: "OPENAI", configId: "cmconfig00000000000000001" } },
  { method: "POST", path: "/api/v1/ai-providers/fixture-provider/test", body: {} },
  { method: "POST", path: "/api/v1/ai-providers/fixture-provider/set-default", body: {} },
  { method: "PATCH", path: "/api/v1/ai-providers/fixture-provider", body: { label: "Updated" } },
  { method: "DELETE", path: "/api/v1/ai-providers/fixture-provider" },
  { method: "POST", path: "/api/v1/secret-vault", body: { provider: "OPENAI", label: "Fixture", value: "dummy-value" } },
  { method: "POST", path: "/api/v1/secret-vault/fixture-secret/rotate", body: { value: "dummy-rotated-value" } },
  { method: "POST", path: "/api/v1/secret-vault/fixture-secret/test", body: {} },
  { method: "PATCH", path: "/api/v1/secret-vault/fixture-secret", body: { label: "Updated" } },
  { method: "DELETE", path: "/api/v1/secret-vault/fixture-secret" },
  { method: "POST", path: "/api/v1/domains", body: { tenantId: child, domain: "fixture.example.test", portalType: "CUSTOMER", isPrimary: true } },
  { method: "POST", path: "/api/v1/domains/fixture-domain/check", body: {} },
  { method: "PATCH", path: "/api/v1/domains/fixture-domain", body: { isPrimary: true } },
  { method: "DELETE", path: "/api/v1/domains/fixture-domain" },
  { method: "PUT", path: "/api/v1/domains/infrastructure-config", body: { partnerTenantId: own, zoneId: "fixture-zone" } },
  { method: "POST", path: "/api/v1/domains/infrastructure-config/test", body: { partnerTenantId: own } },
  { method: "POST", path: "/api/v1/domains/fixture-domain/remediate", body: { partnerTenantId: own } },
];
async function request(action: { method: string; path: string; body?: unknown }, headers: Record<string, string> = signed) { return fetch(origin + action.path, { method: action.method, headers, ...(action.body === undefined ? {} : { body: JSON.stringify(action.body) }) }); }
function noProtectedCalls() { for (const fn of [...Object.values(m.provider), ...Object.values(m.vault), ...Object.values(m.gateway), ...Object.values(m.domain), ...Object.values(m.infra), m.usage, m.recordUsage, m.audit, m.keyLog, m.activity, m.tenantGet, m.tenantFind, m.transaction]) expect(fn).not.toHaveBeenCalled(); }

describe.each(["FINANCE", "SUPPORT", "AUDITOR"])("platform %s cannot mutate shared routers", role => {
  it.each(mutations)("denies $method $path before all handler/provider/database work", async action => {
    const response = await request({ ...action, body: action.method === "DELETE" ? undefined : { deliberately: "invalid body must still deny first" } }, { ...signed, "test-platform-role": role });
    expect(response.status).toBe(403); noProtectedCalls();
  });
});
describe.each(["OWNER", "OPERATIONS", "legacy-null", "legacy-undefined"])("platform %s keeps ordinary OPS", role => {
  it.each(mutations)("reaches the fixture $method $path without real side effects", async action => {
    const response = await request(action, { ...signed, "test-platform-role": role });
    expect(response.status).toBeGreaterThanOrEqual(200); expect(response.status).toBeLessThan(300);
    expect(m.vault.reveal).not.toHaveBeenCalled();
  });
});
const revealVariants = ["/api/v1/secret-vault/fixture-secret/reveal", "/api/v1/secret-vault/fixture-secret/REVEAL", "/API/V1/Secret-Vault/fixture-secret/ReVeAl/", "/api/v1/secret-vault/fixture-secret/reveal?review=1", "/api/v1/secret-vault/fixture-secret/REVEAL/?review=1"];
describe.each(["OPERATIONS", "FINANCE", "SUPPORT", "AUDITOR", "UNKNOWN"])("platform %s cannot obtain plaintext", role => {
  it.each(revealVariants)("denies real Express case/query/slash variant %s", async path => {
    expect((await request({ method: "POST", path, body: {} }, { ...signed, "test-platform-role": role })).status).toBe(403); noProtectedCalls();
  });
});
it.each(["OWNER", "legacy-null", "legacy-undefined"])("only %s can reveal the dummy fixture and retains audit", async role => {
  const response = await request({ method: "POST", path: revealVariants[2], body: {} }, { ...signed, "test-platform-role": role });
  expect(response.status).toBe(200); expect(await response.json()).toMatchObject({ data: { value: "dummy-local-reveal-only" } });
  expect(m.vault.reveal).toHaveBeenCalledExactlyOnceWith({ scope: "PLATFORM", tenantId: null }, "fixture-secret"); expect(m.audit).toHaveBeenCalledWith(expect.objectContaining({ action: "SECRET_REVEAL", newValues: { revealed: true, provider: "OPENAI" } }));
});
it.each(["OWNER", "OPERATIONS", "FINANCE", "SUPPORT", "AUDITOR"])("%s retains redacted reads in each canonical router", async role => {
  for (const path of ["/api/v1/ai-providers", "/api/v1/secret-vault", "/api/v1/domains"]) {
    const response = await request({ method: "GET", path }, { ...signed, "test-platform-role": role }); expect(response.status).toBe(200); expect(await response.text()).not.toMatch(/ciphertext|dummy-local-reveal|dummy-value/);
  }
});
it.each(["HEAD", "OPTIONS"])("safe %s does not invoke reveal or mutate", async method => {
  for (const path of ["/api/v1/ai-providers", "/api/v1/secret-vault", "/api/v1/domains"]) expect((await request({ method, path }, { ...signed, "test-platform-role": "AUDITOR" })).status).toBe(200);
  expect(m.audit).not.toHaveBeenCalled(); expect(m.vault.reveal).not.toHaveBeenCalled(); expect(m.transaction).not.toHaveBeenCalled();
});
it("denies anonymous, unknown platform roles and trimmed permissions before reads", async () => {
  for (const path of ["/api/v1/ai-providers", "/api/v1/secret-vault", "/api/v1/domains"]) {
    for (const [headers, status] of [[{}, 401], [{ ...signed, "test-platform-role": "UNKNOWN" }, 403], [{ ...signed, "test-trim-permission": "yes" }, 403]] as Array<[Record<string, string>, number]>) expect((await request({ method: "GET", path }, headers)).status).toBe(status);
  }
  noProtectedCalls();
});
it.each(["BUSINESS_ADMIN", "WHITE_LABEL_ADMIN"])("preserves %s own provider/vault context and does not trust requested PLATFORM scope", async role => {
  const headers = { ...signed, "test-role": role, "test-platform-role": "AUDITOR" };
  const response = await request({ method: "POST", path: "/api/v1/ai-providers", body: { provider: "OPENAI", label: "Owned", scope: "PLATFORM", tenantId: foreign } }, headers); expect(response.status).toBe(201);
  expect(m.provider.create).toHaveBeenCalledWith({ scope: role === "BUSINESS_ADMIN" ? "CUSTOMER" : "PARTNER", tenantId: own }, expect.objectContaining({ label: "Owned" }));
  expect((await request({ method: "POST", path: "/api/v1/secret-vault/fixture-secret/reveal", body: {} }, headers)).status).toBe(200);
  expect(m.vault.reveal).toHaveBeenCalledWith({ scope: role === "BUSINESS_ADMIN" ? "CUSTOMER" : "PARTNER", tenantId: own }, "fixture-secret");
});
it("keeps customer support/impersonation module mutation protection", async () => {
  for (const headers of [{ ...signed, "test-role": "BUSINESS_ADMIN", "test-support-actor": "support" }, { ...signed, "test-role": "BUSINESS_ADMIN", "test-impersonating": "yes" }]) expect((await request({ method: "PATCH", path: "/api/v1/ai-providers/fixture-provider", body: { modules: ["COPYWRITING"] } }, headers)).status).toBe(403);
  noProtectedCalls();
});
it.each(["TEAM_LEAD", "AGENT"])("keeps existing %s base denials", async role => {
  for (const path of ["/api/v1/ai-providers", "/api/v1/secret-vault", "/api/v1/domains"]) expect((await request({ method: "GET", path }, { ...signed, "test-role": role })).status).toBe(403);
  noProtectedCalls();
});
it("retains partner branding capability and paid-first-term gates", async () => {
  for (const partnerRole of ["ADMIN", "STAFF"]) expect((await request({ method: "POST", path: "/api/v1/domains/fixture-domain/check", body: {} }, { ...signed, "test-role": "WHITE_LABEL_ADMIN", "test-partner-role": partnerRole })).status).toBe(403);
  expect(m.tenantFind).not.toHaveBeenCalled(); expect(m.domain.check).not.toHaveBeenCalled();
  paid = false;
  expect((await request({ method: "POST", path: "/api/v1/domains/fixture-domain/check", body: {} }, { ...signed, "test-role": "WHITE_LABEL_ADMIN" })).status).toBe(403);
  expect(m.tenantFind).toHaveBeenCalledWith({ where: { id: own, type: "WHITE_LABEL" }, select: { partnerFirstTermPaymentRequired: true, partnerTierPaidUntil: true } }); expect(m.domain.get).not.toHaveBeenCalled(); expect(m.domain.check).not.toHaveBeenCalled();
});
it("retains paid partner own/child ownership and blocks foreign domain effects", async () => {
  const headers = { ...signed, "test-role": "WHITE_LABEL_ADMIN" };
  domainTenant = child; expect((await request({ method: "POST", path: "/api/v1/domains/fixture-domain/check", body: {} }, headers)).status).toBe(200); expect(m.domain.check).toHaveBeenCalledOnce();
  m.domain.check.mockClear(); domainTenant = foreign;
  expect((await request({ method: "POST", path: "/api/v1/domains/fixture-domain/check", body: {} }, headers)).status).toBe(403); expect(m.domain.check).not.toHaveBeenCalled();
  expect((await request({ method: "POST", path: "/api/v1/domains", body: { tenantId: foreign, domain: "new.example.test", portalType: "CUSTOMER" } }, headers)).status).toBe(403); expect(m.domain.create).not.toHaveBeenCalled();
});
it("refuses a domain where no portal would answer", async () => {
  const headers = { ...signed, "test-role": "WHITE_LABEL_ADMIN" };
  for (const portalType of ["PARTNER", "DEMO", "API", "TRACKING"]) {
    expect((await request({ method: "POST", path: "/api/v1/domains", body: { domain: "new.example.test", portalType } }, headers)).status).toBe(400);
  }
  m.tenantGet.mockResolvedValue({ id: child, type: "BUSINESS", parentTenant: null });
  expect((await request({ method: "POST", path: "/api/v1/domains", body: { tenantId: child, domain: "new.example.test", portalType: "CUSTOMER" } }, { ...signed, "test-role": "SUPER_ADMIN" })).status).toBe(400);
  expect(m.domain.create).not.toHaveBeenCalled();
});
