import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";

// Run with node --env-file=<isolated preview env> --import tsx.
// This probes the real HTTP API, database, native job processor and widget polling.
// Default mode invokes the processor directly. Optional scheduler mode starts
// only the native reply consumer after proving the isolated backend is idle.
// It uses Website text/buttons, so no model or external messaging provider runs.
const db = new URL(process.env.DATABASE_URL ?? "");
const origin = new URL(process.env.API_URL ?? "");
if (process.env.NEXAFLOW_NATIVE_BACKEND_SMOKE !== "1" ||
    db.hostname !== "127.0.0.1" || !db.port ||
    !/^\/nexaflow_(?:native_flow_[a-z\d_]+|calling_test_wa)$/.test(db.pathname) ||
    origin.hostname !== "127.0.0.1" || !origin.port || process.env.APP_MODE !== "api") {
  throw new Error("Explicit isolated database, loopback API and API-only mode are required.");
}
for (const override of [process.env.DATABASE_URL_POOLED, process.env.DATABASE_URL_READ]) {
  if (override && new URL(override).href !== db.href) throw new Error("Database overrides must use the same isolated preview.");
}
assert(process.env.SEED_BUSINESS_ADMIN_EMAIL && process.env.SEED_PANEL_PASSWORD, "Sample login must be configured.");
const schedulerMode = process.env.NEXAFLOW_NATIVE_BACKEND_SCHEDULER === "1";
if (schedulerMode) {
  const redis = new URL(process.env.REDIS_URL ?? "");
  assert(redis.hostname === "127.0.0.1" && redis.port, "Scheduler proof requires isolated loopback Redis.");
}

const { prisma } = await import("../packages/db/dist/index.js");
const { processNativeAiReply } = await import("../apps/api/src/services/nativeAiReply.service.ts");
const { closeWebchatStream } = await import("../apps/api/src/services/webchatStream.service.ts");
const { closeRedis } = await import("../apps/api/src/lib/redis.ts");
const { closeQueues, getNativeAiReplyQueue } = await import("../apps/api/src/lib/queue.ts");
const { startNativeAiReplyWorker, stopNativeAiReplyWorker } = await import("../apps/api/src/services/nativeAiReply.worker.ts");
let token;
let tenantId;
let flowId;
let schedulerState;
const scheduledJobs = new Set();
const marker = `native-proof-${randomUUID().slice(0, 8)}`;
const sessionId = `backend-proof-${randomUUID()}`;
const evidence = { story: `authenticated publish/binding → Website inbound → ${schedulerMode ? "BullMQ recurring native scanner" : "durable job processor (direct call)"} → quick reply → pinned-version completion → poll`, schedulerDispatchVerified: false, externalProvidersCalled: false };

async function eventually(check, label, timeout = 45_000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const result = await check();
    if (result) return result;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error(`Timed out: ${label}`);
}

async function startSchedulerProof() {
  assert.equal(await prisma.aiAgentChannelBinding.count({ where: { enabled: true } }), 0, "All AI bindings must be off before scheduler acceptance.");
  assert.equal(await prisma.nativeFlowBinding.count({ where: { enabled: true } }), 0, "All native visual bindings must be off before scheduler acceptance.");
  assert.equal(await prisma.nativeAiReplyJob.count({ where: { status: { in: ["PENDING", "RUNNING", "SENDING"] } } }), 0, "The durable native outbox must be idle.");
  assert.equal(await prisma.flowRun.count({ where: { channel: { in: ["INSTAGRAM", "FACEBOOK", "WEBCHAT"] }, status: { in: ["RUNNING", "WAITING"] } } }), 0, "Native flows must be idle.");
  assert.equal(await prisma.commentReplyLog.count({ where: { processingStatus: { in: ["PENDING", "RUNNING"] } } }), 0, "Comment outbox must be idle.");
  const queue = getNativeAiReplyQueue();
  assert.equal((await queue.getWorkers()).length, 0, "No other native consumer may own this isolated proof.");
  assert.equal((await queue.getJobCounts("active")).active, 0);
  schedulerState = { wasPaused: await queue.isPaused(), hadScheduler: Boolean(await queue.getJobScheduler("native-ai-reply-outbox")), completedJobIds: new Set((await queue.getCompleted(0, 20)).map(job => job.id)) };
  await queue.pause();
  await startNativeAiReplyWorker();
  await eventually(async () => (await queue.getWorkers()).length === 1, "native consumer registration", 5000);
  assert(await queue.getJobScheduler("native-ai-reply-outbox"));
  await queue.resume();
  evidence.isolatedSchedulerStartup = true;
}

async function stopSchedulerProof() {
  if (!schedulerState) return;
  stopNativeAiReplyWorker();
  await closeQueues();
  const queue = getNativeAiReplyQueue();
  assert.equal((await queue.getWorkers()).length, 0, "Native proof consumer must stop before cleanup.");
  if (!schedulerState.hadScheduler) await queue.removeJobScheduler("native-ai-reply-outbox");
  if (schedulerState.wasPaused) await queue.pause();
  else await queue.resume();
  evidence.schedulerStoppedAndQueueStateRestored = true;
}

async function request(path, method = "GET", body, expected = 200, authenticated = true) {
  const response = await fetch(new URL(`/api/v1${path}`, origin), {
    method,
    headers: { "Content-Type": "application/json", Origin: process.env.WEB_URL ?? origin.origin,
      ...(authenticated && token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(15_000),
  });
  const result = await response.json();
  assert.equal(response.status, expected, `${method} ${path} returned ${response.status}: ${result.error?.message ?? "unexpected result"}`);
  return result.data;
}

async function processInbound(inboundMessageId) {
  const job = await prisma.nativeAiReplyJob.findUniqueOrThrow({ where: { tenantId_inboundMessageId: { tenantId, inboundMessageId } } });
  if (schedulerMode) {
    await eventually(async () => {
      const current = await prisma.nativeAiReplyJob.findUniqueOrThrow({ where: { id: job.id } });
      assert(!["FAILED", "UNKNOWN", "SKIPPED"].includes(current.status), `Scheduled native job stopped: ${current.status} (${current.reason})`);
      return current.status === "SENT";
    }, "scheduled native outbox completion");
    scheduledJobs.add(job.id);
  } else await Promise.all([processNativeAiReply(tenantId, job.id), processNativeAiReply(tenantId, job.id)]);
  return job;
}

try {
  const login = await request("/auth/login", "POST", {
    email: process.env.SEED_BUSINESS_ADMIN_EMAIL, password: process.env.SEED_PANEL_PASSWORD,
  }, 200, false);
  token = login.accessToken;
  tenantId = login.user.tenantId;
  assert(token && tenantId && login.user.role === "BUSINESS_ADMIN", "Normal customer authentication must succeed.");
  const localUser = await prisma.user.findFirst({ where: { id: login.user.id, tenantId, role: "BUSINESS_ADMIN", status: "ACTIVE" }, select: { email: true } });
  assert(localUser && localUser.email.toLowerCase() === process.env.SEED_BUSINESS_ADMIN_EMAIL.toLowerCase(), "API login must match this isolated database's sample account.");
  // Before any HTTP mutation, create a harmless local-only nonce and require
  // the authenticated API to read it. This also detects a loopback API that
  // accidentally points at a different database or a stale read replica.
  const sentinel = await prisma.chatbotFlow.create({ data: { tenantId, name: `${marker}-datastore`, trigger: "manual", triggerKeywords: [],
    nodes: JSON.stringify([{ id: "end", type: "END", isEntry: true, config: {} }]), edges: "[]", isActive: false, isPublished: false, whatsappEnabled: false } });
  const sentinelRead = await request(`/flows/${sentinel.id}`);
  assert.equal(sentinelRead.id, sentinel.id);
  assert.equal(sentinelRead.name, sentinel.name);
  evidence.apiDatabaseConsistency = true;
  assert.equal(await prisma.nativeFlowBinding.count({ where: { tenantId, enabled: true } }), 0, "Use an isolated sample workspace without existing native graph bindings.");
  assert.equal(await prisma.aiAgentChannelBinding.count({ where: { tenantId, enabled: true } }), 0, "Sample AI must remain off during the graph-only proof.");
  evidence.normalAuthentication = true;
  if (schedulerMode) await startSchedulerProof();

  const options = await request("/flows/channel-options");
  assert(options.options.some(row => row.channel === "WEBCHAT" && row.accountId === tenantId && row.available), "Website must be an available native channel.");
  const capabilities = await request("/flows/channel-capabilities");
  assert(capabilities.channels.find(row => row.channel === "WEBCHAT").nodeTypes.includes("BUTTONS"));
  const definition = { nodes: [
    { id: "start", type: "START", isEntry: true, config: {}, next: "topic" },
    { id: "topic", type: "BUTTONS", config: { body: "Choose a backend proof topic", buttons: [{ id: "support", title: "Support" }], waitForButtonReply: true }, branches: { "button:support": "reply", typed: "reply" } },
    { id: "reply", type: "MESSAGE", config: { text: "Original published reply verified." }, next: "end" },
    { id: "end", type: "END", config: {} },
  ], edges: [] };
  const flow = await request("/flows", "POST", { name: marker, trigger: "keyword", triggerKeywords: [marker], definition, isActive: true, isPublished: true, whatsappEnabled: false }, 201);
  flowId = flow.id;
  await request(`/flows/${flowId}/channel-bindings`, "PUT", { bindings: [{ channel: "WEBCHAT", accountId: tenantId, enabled: true, priority: 0 }] });
  assert.equal((await request(`/flows/${flowId}/channel-bindings`)).bindings[0].enabled, true);
  evidence.bindingSaveReload = true;

  const initial = { sessionId, text: marker, clientMessageId: randomUUID() };
  const inbound = await request(`/public/webchat/${tenantId}/message`, "POST", initial, 201, false);
  await processInbound(inbound.messageId);
  const repeated = await request(`/public/webchat/${tenantId}/message`, "POST", initial, 201, false);
  assert.equal(repeated.messageId, inbound.messageId);
  await processInbound(repeated.messageId);
  assert.equal(await prisma.nativeAiReplyJob.count({ where: { tenantId, inboundMessageId: inbound.messageId } }), 1);
  let messages = await request(`/public/webchat/${tenantId}/messages?sessionId=${encodeURIComponent(sessionId)}`, "GET", undefined, 200, false);
  const prompt = messages.find(row => row.from === "business" && row.payload?.type === "quick_replies");
  assert(prompt?.payload.choices[0].id, "Confirmed quick replies must reach the real widget polling API.");
  assert.equal(messages.filter(row => row.from === "business").length, 1);
  const contact = await prisma.contact.findFirstOrThrow({ where: { tenantId, channel: "WEBCHAT", phoneNumber: `webchat:${sessionId}` } });
  const run = await prisma.flowRun.findFirstOrThrow({ where: { tenantId, flowId, contactId: contact.id, channel: "WEBCHAT" } });
  assert.equal(run.status, "WAITING");
  evidence.durableInboundDeduplication = true;
  evidence.confirmedQuickReplyAndWait = true;

  const newerDefinition = structuredClone(definition);
  newerDefinition.nodes.find(node => node.id === "reply").config.text = "New version must not change a waiting run.";
  const draft = await request(`/flows/${flowId}/draft`, "PATCH", { expectedRevision: flow.editRevision, definition: newerDefinition });
  await request(`/flows/${flowId}/publish`, "POST", { expectedRevision: draft.editRevision, note: "Local version-pinning acceptance" });
  const answer = await request(`/public/webchat/${tenantId}/message`, "POST", { sessionId, text: "Support", replyId: prompt.payload.choices[0].id, clientMessageId: randomUUID() }, 201, false);
  await processInbound(answer.messageId);
  messages = await request(`/public/webchat/${tenantId}/messages?sessionId=${encodeURIComponent(sessionId)}`, "GET", undefined, 200, false);
  const outbound = messages.filter(row => row.from === "business");
  assert.equal(outbound.length, 2);
  assert(outbound.some(row => row.text === "Original published reply verified."));
  assert(!outbound.some(row => row.text === "New version must not change a waiting run."));
  const finished = await prisma.flowRun.findFirstOrThrow({ where: { id: run.id, tenantId } });
  assert.equal(finished.status, "COMPLETED");
  assert.equal(finished.flowVersion, run.flowVersion);
  assert.equal(await prisma.flowRun.count({ where: { tenantId, flowId, contactId: contact.id } }), 1);
  evidence.pinnedVersionResume = true;
  evidence.oneCompletedRunAndTwoConfirmedReplies = true;
  await request(`/flows/${flowId}/channel-bindings`, "PUT", { bindings: [{ channel: "WEBCHAT", accountId: "foreign-workspace", enabled: true, priority: 0 }] }, 400);
  evidence.foreignAccountRejected = true;
  if (schedulerMode) {
    assert.equal(scheduledJobs.size, 2, "The scanner must handle both genuine inbound messages.");
    const queue = getNativeAiReplyQueue();
    // Completed history is capped at 1,000. A new completion can evict an old
    // one without increasing the count, so observe a new job identity instead.
    await eventually(async () => (await queue.getCompleted(0, 20)).some(job => !schedulerState.completedJobIds.has(job.id)), "new completed BullMQ scanner job", 5000);
    evidence.newScannerCompletionObserved = true;
    evidence.scheduledInboundJobs = scheduledJobs.size;
    evidence.schedulerDispatchVerified = true;
  }
} finally {
  try {
    try { await stopSchedulerProof(); }
    finally { if (tenantId) {
      const names = [marker, `${marker}-datastore`];
      const fixtures = await prisma.chatbotFlow.findMany({ where: { tenantId, name: { in: names } }, select: { id: true } });
      const fixtureIds = fixtures.map(row => row.id);
      if (fixtureIds.length) {
        await prisma.nativeFlowBinding.deleteMany({ where: { tenantId, flowId: { in: fixtureIds } } });
        await prisma.flowRun.deleteMany({ where: { tenantId, flowId: { in: fixtureIds } } });
        await prisma.chatbotFlow.deleteMany({ where: { tenantId, id: { in: fixtureIds }, name: { in: names } } });
      }
      await prisma.contact.deleteMany({ where: { tenantId, channel: "WEBCHAT", phoneNumber: `webchat:${sessionId}` } });
      assert.equal(await prisma.chatbotFlow.count({ where: { tenantId, name: { in: names } } }), 0, "Fixture flows must be removed.");
      assert.equal(await prisma.contact.count({ where: { tenantId, phoneNumber: `webchat:${sessionId}` } }), 0, "Fixture visitor data must be removed.");
      evidence.fixtureCleaned = true;
    } }
  } finally {
    await Promise.allSettled([closeWebchatStream(), closeQueues(), closeRedis(), prisma.$disconnect()]);
  }
}
await mkdir(new URL("../outputs/", import.meta.url), { recursive: true });
const reportName = process.env.NEXAFLOW_NATIVE_BACKEND_REPORT ?? `${schedulerMode ? "native-backend-scheduler-acceptance" : "native-backend-acceptance"}.json`;
assert(/^[a-z0-9-]+\.json$/.test(reportName), "Use a report filename within outputs.");
await writeFile(new URL(`../outputs/${reportName}`, import.meta.url), JSON.stringify(evidence, null, 2) + "\n");
console.log(JSON.stringify(evidence));
