import express, { type NextFunction, type Request, type Response } from "express";
import type { Server } from "node:http";
import { ApiError, UserRole } from "@nexaflow/shared";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import routes from "./admin.routes";

const m = vi.hoisted(() => ({ depth: vi.fn(), jobs: vi.fn(), audit: vi.fn(), groupBy: vi.fn(), risks: vi.fn() }));
vi.mock("@nexaflow/db", () => ({ prisma: { walletRiskAssessment: { groupBy: m.groupBy, findMany: m.risks } }, prismaRead: {} }));
vi.mock("../middleware/auth", () => ({ requireAuth: (_req: Request, _res: Response, next: NextFunction) => next() }));
vi.mock("../lib/queue", () => {
  const queue = (name: string) => () => ({ name, getJobs: m.jobs });
  return {
    getCampaignQueue: queue("campaign-dispatch"), getAppointmentQueue: queue("appointment-dispatch"),
    getCommentAutomationQueue: queue("comment-automation"),
    getSocialCommentAutomationQueue: queue("social-comment-automation"), getTelegramWorkQueue: queue("telegram-work"),
    getFlowQueue: queue("flow-dispatch"), getSlaQueue: queue("sla-dispatch"), getWebhookQueue: queue("webhook-delivery"),
    getLeadFollowUpQueue: queue("lead-followup-dispatch"), getWabaTokenExpiryQueue: queue("waba-token-expiry"),
    getKnowledgeBaseEmbeddingQueue: queue("knowledge-base-embedding"), getWalletReconciliationQueue: queue("wallet-reconciliation"),
    getNativeAiReplyQueue: queue("native-ai-replies"), getSmsScheduleQueue: queue("sms-schedules"), getEmailMarketingQueue: queue("email-marketing"), queueDepth: m.depth,
  };
});
vi.mock("../lib/redis", () => ({ pingRedis: vi.fn() }));
vi.mock("../lib/observability", () => ({ metricsRegistry: {} }));
vi.mock("../services/ai.service", () => ({}));
vi.mock("../services/features.service", () => ({ ALL_FEATURES: [], FEATURE_LABELS: {} }));
vi.mock("../services/audit.service", () => ({ logAudit: m.audit, extractRequestMeta: () => ({}) }));
vi.mock("../services/walletReconciliation.service", () => ({}));
vi.mock("../services/adminBillingOverview.service", () => ({}));
vi.mock("../services/serverSecurity.service", () => ({}));
vi.mock("../services/subscriptionLifecycle.service", () => ({}));
vi.mock("../services/customerPlanCheckout.service", () => ({}));

let server: Server;
let base: string;
beforeAll(async () => {
  const app = express();
  app.use(express.json(), (req, _res, next) => {
    Object.assign(req, { userId: "platform-operator", userRole: req.get("x-role") ?? UserRole.SUPER_ADMIN, platformRole: req.get("x-platform-role") ?? "OWNER" });
    next();
  });
  app.use("/api/v1/admin", routes);
  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    res.status(error instanceof ApiError ? error.statusCode : 500).end();
  });
  await new Promise<void>(resolve => { server = app.listen(0, "127.0.0.1", resolve); });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Queue route fixture did not start.");
  base = `http://127.0.0.1:${address.port}/api/v1/admin`;
});
afterAll(() => new Promise<void>(resolve => server.close(() => resolve())));
beforeEach(() => {
  vi.resetAllMocks();
  m.depth.mockResolvedValue({ waiting: 1, active: 2, delayed: 3, failed: 4, completed: 5 });
  m.jobs.mockResolvedValue([]);
});

it("includes native reply scans in the existing Super Admin queue depth contract", async () => {
  const response = await fetch(`${base}/queues`, { headers: { "x-platform-role": "AUDITOR" } });
  expect(response.status).toBe(200);
  const { data } = await response.json();
  expect(data.queues).toContainEqual({ name: "native-ai-replies", waiting: 1, active: 2, delayed: 3, failed: 4, completed: 5 });
  expect(data.queues).toContainEqual({ name: "comment-automation", waiting: 1, active: 2, delayed: 3, failed: 4, completed: 5 });
  expect(data.queues).toContainEqual({ name: "social-comment-automation", waiting: 1, active: 2, delayed: 3, failed: 4, completed: 5 });
  expect(data.queues).toContainEqual({ name: "telegram-work", waiting: 1, active: 2, delayed: 3, failed: 4, completed: 5 });
  expect(data.queues).toContainEqual({ name: "sms-schedules", waiting: 1, active: 2, delayed: 3, failed: 4, completed: 5 });
  expect(data.queues).toContainEqual({ name: "email-marketing", waiting: 1, active: 2, delayed: 3, failed: 4, completed: 5 });
  expect(data.queues).toHaveLength(15);
  expect(m.depth).toHaveBeenCalledTimes(15);
  expect(Number.isFinite(Date.parse(data.checkedAt))).toBe(true);
});

it("allows a platform reader to inspect failed native scans but blocks retry mutations", async () => {
  const headers = { "x-platform-role": "AUDITOR" };
  const response = await fetch(`${base}/queues/native-ai-replies/failed?limit=5`, { headers });
  expect(response.status).toBe(200);
  expect(m.jobs).toHaveBeenCalledExactlyOnceWith("failed", 0, 4, false);
  expect(await response.json()).toMatchObject({ data: { queue: "native-ai-replies", jobs: [] } });
  expect((await fetch(`${base}/queues/native-ai-replies/retry-failed`, { method: "POST", headers })).status).toBe(403);
});

it.each([UserRole.BUSINESS_ADMIN, UserRole.TEAM_LEAD, UserRole.AGENT, UserRole.WHITE_LABEL_ADMIN])("keeps %s outside platform queue diagnostics", async role => {
  expect((await fetch(`${base}/queues`, { headers: { "x-role": role } })).status).toBe(403);
  expect(m.depth).not.toHaveBeenCalled();
});

it("records queue changes made by a super admin who has no tenant", async () => {
  const response = await fetch(`${base}/queues/webhook-delivery/retry-failed`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
  expect(response.status).toBe(200);
  expect(m.audit).toHaveBeenCalledWith(expect.objectContaining({ tenantId: null, userId: "platform-operator", resource: "QueueJob", resourceId: "webhook-delivery" }));
});

it("filters wallet risk by the current assessment, not an older one", async () => {
  const old = new Date("2026-12-01"), now = new Date("2026-12-20");
  m.groupBy.mockResolvedValueOnce([{ tenantId: "recovered", _max: { assessedAt: old } }, { tenantId: "critical", _max: { assessedAt: now } }])
    .mockResolvedValueOnce([{ tenantId: "recovered", _max: { assessedAt: now } }, { tenantId: "critical", _max: { assessedAt: now } }]);
  m.risks.mockResolvedValue([]);
  expect((await fetch(`${base}/wallet-risk?tier=CRITICAL`)).status).toBe(200);
  expect(m.risks).toHaveBeenCalledWith(expect.objectContaining({ where: { OR: [{ tenantId: "critical", assessedAt: now }] } }));
});
