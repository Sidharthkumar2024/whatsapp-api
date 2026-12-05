import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";

// Real Redis registration only. Queues stay paused while consumers exist,
// so no scanner, model, provider request or fixture message can run here.
const db = new URL(process.env.DATABASE_URL ?? "");
const redis = new URL(process.env.REDIS_URL ?? "");
if (process.env.NEXAFLOW_NATIVE_WORKER_SMOKE !== "1" || process.env.APP_MODE !== "api" ||
    db.hostname !== "127.0.0.1" || !db.port || !/^\/nexaflow_(?:native_flow_[a-z\d_]+|calling_test_wa)$/.test(db.pathname) ||
    redis.hostname !== "127.0.0.1" || !redis.port) throw new Error("Explicit isolated loopback DB/Redis and API-only mode are required.");
for (const override of [process.env.DATABASE_URL_POOLED, process.env.DATABASE_URL_READ]) {
  if (override && new URL(override).href !== db.href) throw new Error("Database overrides must use the isolated fixture.");
}

const { prisma } = await import("../packages/db/dist/index.js");
const queues = await import("../apps/api/src/lib/queue.ts");
const native = await import("../apps/api/src/services/nativeAiReply.worker.ts");
const comment = await import("../apps/api/src/services/commentAutomation.worker.ts");
const flow = await import("../apps/api/src/services/flow/engine.ts");
const { closeWebchatStream } = await import("../apps/api/src/services/webchatStream.service.ts");
const { closeRedis } = await import("../apps/api/src/lib/redis.ts");
const states = [];
const evidence = { databaseIdle: false, queuesPausedDuringRegistration: true, schedulerDispatchVerified: false, externalProvidersCalled: false, workers: [] };

try {
  const nativeChannels = ["INSTAGRAM", "FACEBOOK", "WEBCHAT"];
  assert.equal(await prisma.aiAgentChannelBinding.count({ where: { enabled: true } }), 0, "AI bindings must be off.");
  assert.equal(await prisma.nativeFlowBinding.count({ where: { enabled: true } }), 0, "Visual bindings must be off.");
  assert.equal(await prisma.nativeAiReplyJob.count({ where: { status: { in: ["PENDING", "RUNNING", "SENDING"] } } }), 0, "Native outbox must be idle.");
  assert.equal(await prisma.flowRun.count({ where: { channel: { in: nativeChannels }, status: { in: ["RUNNING", "WAITING"] } } }), 0, "Native flows must be idle.");
  assert.equal(await prisma.commentReplyLog.count({ where: { processingStatus: { in: ["PENDING", "RUNNING"] } } }), 0, "Comment outbox must be idle.");
  evidence.databaseIdle = true;

  const specs = [
    { get: queues.getNativeAiReplyQueue, scheduler: "native-ai-reply-outbox", start: native.startNativeAiReplyWorker },
    { get: queues.getCommentAutomationQueue, scheduler: "comment-automation-outbox", start: comment.startCommentAutomationWorker },
    { get: queues.getFlowQueue, scheduler: "scan", start: flow.startFlowWorker },
  ];
  // Finish every safety check before attaching any consumer.
  for (const spec of specs) {
    const queue = spec.get();
    assert.equal((await queue.getWorkers()).length, 0, "Existing consumers make this isolated registration proof unsafe.");
    assert.equal((await queue.getJobCounts("active")).active, 0, "An active scan must finish before this proof.");
    const state = { ...spec, name: queue.name, wasPaused: await queue.isPaused(), hadScheduler: Boolean(await queue.getJobScheduler(spec.scheduler)) };
    states.push(state);
    await queue.pause();
  }
  for (const state of states) await state.start();
  for (const state of states) {
    const queue = state.get();
    let count = 0;
    for (let attempt = 0; attempt < 50; attempt += 1) {
      count = (await queue.getWorkers()).length;
      if (count === 1) break;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert.equal(count, 1, "Exactly one real consumer must register.");
    assert(await queue.getJobScheduler(state.scheduler), "The recurring scanner must register.");
    assert.equal(await queue.isPaused(), true);
    assert.equal((await queue.getJobCounts("active")).active, 0, "Registration must not dispatch work.");
    evidence.workers.push({ queue: state.name, consumerRegistered: true, schedulerRegistered: true, noActiveDispatch: true });
  }
} finally {
  native.stopNativeAiReplyWorker(); comment.stopCommentAutomationWorker(); flow.stopFlowWorker();
  // Stop and await consumers before restoring a queue's original pause state.
  await queues.closeQueues();
  try {
    for (const state of states) {
      const queue = state.get();
      assert.equal((await queue.getWorkers()).length, 0, "Test consumer must close before queue restoration.");
      if (!state.hadScheduler) await queue.removeJobScheduler(state.scheduler);
      if (!state.wasPaused) await queue.resume();
    }
  } finally {
    await Promise.allSettled([queues.closeQueues(), closeWebchatStream(), closeRedis(), prisma.$disconnect()]);
  }
}
evidence.workersStoppedAndQueueStateRestored = true;
await mkdir(new URL("../outputs/", import.meta.url), { recursive: true });
await writeFile(new URL("../outputs/native-worker-registration.json", import.meta.url), JSON.stringify(evidence, null, 2) + "\n");
console.log(JSON.stringify(evidence));
