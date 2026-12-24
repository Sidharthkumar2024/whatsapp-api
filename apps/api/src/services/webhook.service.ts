import crypto from "node:crypto";
import { request } from "node:https";
import { Worker, UnrecoverableError } from "bullmq";
import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import {
  getQueueConnection,
  getWebhookQueue,
  makeBullJobId,
  QueueNames,
  trackWorker,
  type WebhookJobData,
} from "../lib/queue";
import { resolvePublicWebhookDestination } from "../lib/ssrfGuard";
import { automationDeliveries, deliverAutomationEvent } from "./automationConnector.service";
import { createExactDeliveryEvidenceService } from "./publicTemplateExactDelivery.service";
import { createExactInboundEvidenceService } from "./publicTemplateExactInbound.service";

/**
 * Outbound webhook system (V2 §3.3.6 "webhook builder").
 *
 * - Tenants subscribe a URL to one or more events (MESSAGE_RECEIVED, LEAD_CREATED, etc.)
 * - When an event fires we POST a signed JSON payload.
 * - Failed deliveries are persisted to WebhookLog and retried by the worker.
 *
 * Headers on every attempt:
 *   X-NexaFlow-Event         event name
 *   X-NexaFlow-Delivery      stable id for this delivery, the same on every retry (dedupe on it)
 *   X-NexaFlow-Timestamp     unix seconds when this attempt was signed
 *   X-NexaFlow-Signature-256 `t=<timestamp>,v1=<hex HMAC-SHA256 of "<timestamp>.<body>">`
 *                            — reject if the timestamp is more than 5 minutes off
 *   X-NexaFlow-Signature     legacy `sha256=<hex HMAC-SHA256 of body>`, kept for existing receivers
 */

export type WebhookEvent =
  | "MESSAGE_SENT"
  | "MESSAGE_RECEIVED"
  | "LEAD_CREATED"
  | "CONTACT_TAGGED"
  | "CAMPAIGN_COMPLETED"
  | "CONVERSATION_ASSIGNED"
  | "APPOINTMENT_BOOKED"
  | "TOKEN_EXPIRING"
  | "FORM_SUBMITTED"
  | "MESSAGE_STATUS"
  | "CONTACT_OPTED_IN"
  | "CONTACT_OPTED_OUT"
  | "MESSAGE_ECHO"
  | "REMINDER_SENT"
  | "REMINDER_FAILED"
  | "REMINDER_SKIPPED";

interface DeliveryAttempt {
  ok: boolean;
  statusCode: number | null;
  responseBody: string | null;
  error: string | null;
}

function sign(secret: string, body: string): string {
  return (
    "sha256=" +
    crypto.createHmac("sha256", secret).update(body, "utf8").digest("hex")
  );
}

/** Timestamped signature: HMAC over "<unix seconds>.<body>". */
export function signV2(secret: string, body: string, timestamp: number): string {
  const mac = crypto.createHmac("sha256", secret).update(`${timestamp}.${body}`, "utf8").digest("hex");
  return `t=${timestamp},v1=${mac}`;
}

export const SIGNATURE_TOLERANCE_SECONDS = 300;

/**
 * Reference check for receivers (and our own tests): valid signature and a
 * timestamp within 5 minutes. Constant-time compare.
 */
export function verifySignatureV2(secret: string, body: string, header: string, nowSeconds = Math.floor(Date.now() / 1000)): boolean {
  const parts = Object.fromEntries(header.split(",").map((p) => p.trim().split("=", 2) as [string, string]));
  const t = Number(parts.t);
  if (!Number.isInteger(t) || !parts.v1 || Math.abs(nowSeconds - t) > SIGNATURE_TOLERANCE_SECONDS) return false;
  const expected = Buffer.from(signV2(secret, body, t).split("v1=")[1], "hex");
  const given = Buffer.from(parts.v1, "hex");
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}

export function deliveryHeaders(secret: string, body: string, meta: { event: string; deliveryId: string }, now = Date.now()) {
  const timestamp = Math.floor(now / 1000);
  return {
    "X-NexaFlow-Event": meta.event,
    "X-NexaFlow-Delivery": meta.deliveryId,
    "X-NexaFlow-Timestamp": String(timestamp),
    "X-NexaFlow-Signature-256": signV2(secret, body, timestamp),
    "X-NexaFlow-Signature": sign(secret, body),
  };
}

async function deliver(
  url: string,
  secret: string,
  body: string,
  meta: { event: string; deliveryId: string },
  timeoutMs = 8000,
): Promise<DeliveryAttempt> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const destination = await resolvePublicWebhookDestination(url);
    return await new Promise<DeliveryAttempt>((resolve, reject) => {
      let receivedResponse = false;
      function finish(statusCode: number | null, responseBody: string) {
        const ok = statusCode !== null && statusCode >= 200 && statusCode < 300;
        resolve({
          ok,
          statusCode,
          responseBody,
          error: ok ? null : statusCode === null ? "Webhook response missing status." : `HTTP ${statusCode}`,
        });
      }

      // The request keeps the original Host and TLS server name while the
      // socket uses only this attempt's verified addresses. HTTPS does not
      // follow redirects, and the one-shot agent cannot reuse an old socket.
      const outgoing = request(destination.url, {
        agent: false,
        rejectUnauthorized: true,
        lookup: destination.lookup,
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(body, "utf8"),
          ...deliveryHeaders(secret, body, meta),
          "User-Agent": "NexaFlow-Webhook/2.0",
        },
        signal: controller.signal,
      }, (response) => {
        receivedResponse = true;
        const statusCode = response.statusCode ?? null;
        let responseBody = "";
        response.setEncoding("utf8");
        response.on("data", (chunk: string) => {
          responseBody += chunk.slice(0, 2000 - responseBody.length);
        });
        response.once("end", () => finish(statusCode, responseBody));
        response.once("error", () => finish(statusCode, ""));
        response.once("close", () => finish(statusCode, ""));
      });
      outgoing.once("upgrade", (response, socket) => {
        receivedResponse = true;
        socket.destroy();
        finish(response.statusCode ?? 101, "");
      });
      outgoing.once("error", (error) => {
        if (!receivedResponse) reject(error);
      });
      outgoing.once("close", () => {
        if (!receivedResponse) reject(new Error("Webhook connection closed before receiving a response."));
      });
      outgoing.end(body);
    });
  } catch (err) {
    return {
      ok: false,
      statusCode: null,
      responseBody: null,
      error: err instanceof Error ? err.message : "Webhook request failed.",
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fire-and-forget: enqueue a webhook event. For each active subscription that
 * matches the event, attempt delivery. Failures are persisted to WebhookLog
 * with a `nextRetryAt`; the worker handles retries.
 */
export async function emitWebhookEvent(
  tenantId: string,
  event: WebhookEvent,
  payload: Record<string, unknown>,
): Promise<void> {
  // Connected automation tools get the same events, always through the queue.
  try {
    for (const automation of await automationDeliveries(tenantId, event, payload)) {
      await getWebhookQueue().add("automation", { automation }, {
        jobId: makeBullJobId("automation", automation.id),
        attempts: 5,
        backoff: { type: WEBHOOK_BACKOFF, delay: 0 },
        removeOnComplete: true,
        removeOnFail: { age: 7 * 24 * 60 * 60 },
      });
    }
  } catch (err) {
    console.error("[webhook:automation]", err instanceof Error ? err.message : err);
  }
  try {
    const subs = await prisma.webhook.findMany({
      where: { tenantId, isActive: true, events: { has: event } },
    });
    if (subs.length === 0) return;

    const bodyEnvelope = {
      event,
      tenantId,
      occurredAt: new Date().toISOString(),
      data: payload,
    };
    const body = JSON.stringify(bodyEnvelope);

    for (const sub of subs) {
      const deliveryId = crypto.randomUUID();
      const attempt = await deliver(sub.url, sub.secret, body, { event, deliveryId });
      if (attempt.ok) continue;
      // Failed first attempt — persist the audit row and hand the rest to
      // BullMQ. The retry queue uses native attempts + custom backoff,
      // replacing the old nextRetryAt polling.
      const log = await prisma.webhookLog.create({
        data: {
          webhookId: sub.id,
          event,
          payload: body,
          statusCode: attempt.statusCode ?? null,
          response: attempt.responseBody ?? null,
          error: attempt.error ?? null,
          attempt: 1,
          nextRetryAt: null,
          deliveryId,
        },
      });
      void enqueueWebhookRetry(log.id, sub.retryAttempts ?? 7);
    }
  } catch (err) {
    console.error("[webhook:emit]", err);
  }
}

/** Exact delivery evidence is journaled before transport. Deterministic log IDs
 * and delivery UUIDs make a crash/replay enqueue the same audit record/job;
 * this helper never calls a message provider or sends synchronously. */
export async function enqueueExactWebhookEvidence(tenantId: string, event: WebhookEvent, payload: Record<string, unknown>): Promise<boolean> {
  const subs = await prisma.webhook.findMany({ where: { tenantId, isActive: true, events: { has: event } }, select: { id: true, retryAttempts: true } });
  for (const sub of subs) {
    const identity = crypto.createHash("sha256").update(JSON.stringify([tenantId, sub.id, event, payload])).digest("hex"), id = `exact_${identity}`, deliveryId = `${identity.slice(0,8)}-${identity.slice(8,12)}-4${identity.slice(13,16)}-8${identity.slice(17,20)}-${identity.slice(20,32)}`;
    const body = JSON.stringify({ event, tenantId, occurredAt: new Date().toISOString(), data: payload }); await prisma.webhookLog.createMany({ data: [{ id, webhookId: sub.id, event, payload: body, attempt: 0, deliveryId }], skipDuplicates: true }); const saved = await prisma.webhookLog.findUnique({ where: { id }, select: { webhookId: true, statusCode: true, attempt: true } }); if (!saved || saved.webhookId !== sub.id) throw Error("Exact webhook log unavailable");
    if (saved.statusCode && saved.statusCode >= 200 && saved.statusCode < 300) continue;
    // No synchronous attempt has run; include the configured initial attempt.
    await enqueueWebhookRetry(id, (sub.retryAttempts ?? 7) + 1);
  }
  return true;
}

// Retries after 1m, 5m, 30m, 2h, 6h, 12h — about 21 hours in all with the
// default 7 attempts. A subscription's retryAttempts still caps the count.
// Index by BullMQ's `attemptsMade`, which is 1 on the first retry, ...
export const RETRY_DELAYS_MS = [60_000, 5 * 60_000, 30 * 60_000, 2 * 60 * 60_000, 6 * 60 * 60_000, 12 * 60 * 60_000];

const WEBHOOK_BACKOFF = "webhookExponential";

async function enqueueWebhookRetry(
  webhookLogId: string,
  maxAttempts: number,
): Promise<void> {
  const q = getWebhookQueue();
  // attempts counts initial + retries in BullMQ. We've already done the
  // first attempt synchronously; queue the remaining maxAttempts - 1.
  const remaining = Math.max(1, maxAttempts - 1);
  await q.add(
    "deliver",
    { webhookLogId },
    {
      jobId: makeBullJobId("deliver", webhookLogId),
      attempts: remaining,
      backoff: { type: WEBHOOK_BACKOFF, delay: 0 },
    },
  );
}

async function processWebhookDelivery(
  job: { data: WebhookJobData; attemptsMade: number },
): Promise<void> {
  if ("automation" in job.data) {
    try {
      return await deliverAutomationEvent(job.data.automation);
    } catch (error) {
      // Disconnected, switched off or not in the plan: trying again cannot help.
      if (error instanceof ApiError && (error.statusCode === 403 || error.statusCode === 404)) throw new UnrecoverableError(error.message);
      throw error;
    }
  }
  const { webhookLogId } = job.data;
  const log = await prisma.webhookLog.findUnique({
    where: { id: webhookLogId },
  });
  if (!log) {
    throw new UnrecoverableError("WebhookLog row missing");
  }
  const webhook = await prisma.webhook.findUnique({
    where: { id: log.webhookId },
  });
  if (!webhook || !webhook.isActive) {
    await prisma.webhookLog.update({
      where: { id: log.id },
      data: { error: "subscription inactive" },
    });
    // Don't retry — subscription is gone or paused.
    throw new UnrecoverableError("webhook subscription inactive");
  }

  const attempt = await deliver(webhook.url, webhook.secret, log.payload, {
    event: log.event, deliveryId: log.deliveryId ?? log.id,
  });
  // attemptsMade is 0 on the first retry. The audit log's `attempt` reflects
  // the human-readable count (initial=1, +N retries).
  const auditAttempt = (log.attempt ?? 1) + 1;

  if (attempt.ok) {
    await prisma.webhookLog.update({
      where: { id: log.id },
      data: {
        statusCode: attempt.statusCode,
        response: attempt.responseBody,
        error: null,
        attempt: auditAttempt,
      },
    });
    return;
  }

  await prisma.webhookLog.update({
    where: { id: log.id },
    data: {
      statusCode: attempt.statusCode ?? null,
      response: attempt.responseBody ?? null,
      error: attempt.error ?? null,
      attempt: auditAttempt,
    },
  });
  throw new Error(`webhook delivery failed: ${attempt.error ?? "unknown"}`);
}

let webhookWorker: Worker<WebhookJobData> | null = null;
let exactReplayTimer: ReturnType<typeof setInterval> | null = null;
let exactReplayRunning = false;

export async function startWebhookWorker(): Promise<void> {
  if (webhookWorker) return;
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    console.warn("[webhook-worker] database unavailable; worker not started.");
    return;
  }

  webhookWorker = new Worker<WebhookJobData>(
    QueueNames.WEBHOOK_DELIVERY,
    processWebhookDelivery,
    {
      connection: getQueueConnection(),
      concurrency: 4,
      settings: {
        backoffStrategy: (attemptsMade: number) => {
          // attemptsMade is 1-based after the first failure. Clamp to the
          // last element so very late retries don't crash on out-of-range.
          const idx = Math.min(attemptsMade - 1, RETRY_DELAYS_MS.length - 1);
          return RETRY_DELAYS_MS[Math.max(0, idx)];
        },
      },
    },
  );

  webhookWorker.on("failed", (job, err) => {
    // Per-attempt errors are already persisted to WebhookLog. Just log the
    // final-failure case so operators can correlate.
    if (job?.attemptsMade && job.opts.attempts && job.attemptsMade >= job.opts.attempts) {
      console.warn(
        `[webhook-worker] gave up on ${job.id} after ${job.attemptsMade} attempts: ${err?.message}`,
      );
    }
  });
  webhookWorker.on("error", (err) => {
    console.error("[webhook-worker] worker error:", err.message);
  });

  trackWorker(webhookWorker);
  const replay = async () => { if (exactReplayRunning) return; exactReplayRunning = true; try { await createExactDeliveryEvidenceService(prisma, enqueueExactWebhookEvidence).replayBatch(10); await createExactInboundEvidenceService(prisma, enqueueExactWebhookEvidence).replayBatch(10); } catch { console.warn("[webhook-worker] exact event replay unavailable."); } finally { exactReplayRunning = false; } };
  void replay(); exactReplayTimer = setInterval(() => { void replay(); }, 60_000); exactReplayTimer.unref();
}

export function stopWebhookWorker(): void {
  if (exactReplayTimer) { clearInterval(exactReplayTimer); exactReplayTimer = null; }
  if (webhookWorker) {
    void webhookWorker.close();
    webhookWorker = null;
  }
}

/**
 * Sends one TEST event to a subscription right away (no retries) so the
 * receiver can be checked from the settings page. Logged like any delivery.
 */
export async function sendTestWebhook(tenantId: string, webhookId: string) {
  const sub = await prisma.webhook.findFirst({ where: { id: webhookId, tenantId } });
  if (!sub) return null;
  const deliveryId = crypto.randomUUID();
  const body = JSON.stringify({
    event: "TEST", tenantId, occurredAt: new Date().toISOString(),
    data: { message: "This is a test event. If you can read this, your endpoint works." },
  });
  const attempt = await deliver(sub.url, sub.secret, body, { event: "TEST", deliveryId });
  await prisma.webhookLog.create({
    data: {
      webhookId: sub.id, event: "TEST", payload: body, statusCode: attempt.statusCode ?? null,
      response: attempt.responseBody ?? null, error: attempt.error ?? null, attempt: 1, deliveryId,
    },
  });
  return { ok: attempt.ok, statusCode: attempt.statusCode, error: attempt.error, deliveryId };
}

/**
 * "Retry now" from the delivery log (ADR-088): one more attempt with the
 * same body and the same X-NexaFlow-Delivery id, signed with the current
 * secret. On success any queued automatic retry for it is dropped.
 * Receivers may still see it twice (delivery is at least once).
 */
export async function retryWebhookDelivery(tenantId: string, webhookId: string, logId: string) {
  const sub = await prisma.webhook.findFirst({ where: { id: webhookId, tenantId } });
  if (!sub) return null;
  const log = await prisma.webhookLog.findFirst({ where: { id: logId, webhookId: sub.id } });
  if (!log) return null;
  if (!sub.isActive) throw new ApiError(ErrorCodes.CONFLICT, 409, "Turn this webhook on before retrying.");

  const deliveryId = log.deliveryId ?? log.id;
  const attempt = await deliver(sub.url, sub.secret, log.payload, { event: log.event, deliveryId });
  const updated = await prisma.webhookLog.update({
    where: { id: log.id },
    data: {
      statusCode: attempt.statusCode ?? null,
      response: attempt.responseBody ?? null,
      error: attempt.ok ? null : attempt.error ?? null,
      attempt: { increment: 1 },
    },
    select: { attempt: true },
  });
  if (attempt.ok) {
    try {
      const job = await getWebhookQueue().getJob(makeBullJobId("deliver", log.id));
      await job?.remove();
    } catch {
      // Already running or gone; the receiver dedupes on the delivery id.
    }
  }
  return { ok: attempt.ok, statusCode: attempt.statusCode, error: attempt.error, deliveryId, attempt: updated.attempt };
}
