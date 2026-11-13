import { EventEmitter } from "node:events";
import type { RequestOptions } from "node:https";
import { Readable } from "node:stream";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  findSub: vi.fn(),
  findLog: vi.fn(),
  updateLog: vi.fn(),
  getJob: vi.fn(),
  request: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    webhook: { findFirst: m.findSub },
    webhookLog: { findFirst: m.findLog, update: m.updateLog },
  },
}));
vi.mock("../lib/queue", () => ({
  getQueueConnection: () => ({}),
  getWebhookQueue: () => ({ getJob: m.getJob }),
  makeBullJobId: (_name: string, id: string) => `deliver:${id}`,
  QueueNames: { WEBHOOK_DELIVERY: "webhook" },
  trackWorker: () => {},
}));
vi.mock("../lib/ssrfGuard", () => ({
  resolvePublicWebhookDestination: async (url: string) => ({ url: new URL(url), lookup: () => undefined }),
}));
vi.mock("node:https", () => ({ request: m.request }));

import { retryWebhookDelivery, verifySignatureV2 } from "./webhook.service";

const sub = { id: "wh1", tenantId: "t1", url: "https://hooks.example.test/x", secret: "s3cret", isActive: true };
const log = { id: "log1", webhookId: "wh1", event: "MESSAGE_RECEIVED", payload: '{"event":"MESSAGE_RECEIVED"}', deliveryId: "dlv-123", attempt: 3 };

function respond(statusCode: number) {
  const sent: Array<{ headers: Record<string, string>; body: string }> = [];
  m.request.mockImplementation((_dest: URL, options: RequestOptions, onResponse: (r: unknown) => void) =>
    Object.assign(new EventEmitter(), {
      end(body: string) {
        sent.push({ headers: options.headers as Record<string, string>, body });
        onResponse(Object.assign(Readable.from(["ok"]), { statusCode, headers: {} }));
      },
    }));
  return sent;
}

beforeEach(() => {
  vi.clearAllMocks();
  m.findSub.mockResolvedValue(sub);
  m.findLog.mockResolvedValue(log);
  m.updateLog.mockResolvedValue({ attempt: 4 });
});

describe("retry now (ADR-088)", () => {
  it("re-sends the same body with the same delivery id and drops the queued retry", async () => {
    const sent = respond(200);
    const remove = vi.fn();
    m.getJob.mockResolvedValue({ remove });

    const out = await retryWebhookDelivery("t1", "wh1", "log1");

    expect(m.findSub).toHaveBeenCalledWith({ where: { id: "wh1", tenantId: "t1" } });
    expect(m.findLog).toHaveBeenCalledWith({ where: { id: "log1", webhookId: "wh1" } });
    expect(sent[0].body).toBe(log.payload);
    expect(sent[0].headers["X-NexaFlow-Delivery"]).toBe("dlv-123");
    expect(verifySignatureV2("s3cret", log.payload, sent[0].headers["X-NexaFlow-Signature-256"])).toBe(true);
    expect(m.updateLog).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "log1" }, data: expect.objectContaining({ statusCode: 200, error: null, attempt: { increment: 1 } }) }));
    expect(m.getJob).toHaveBeenCalledWith("deliver:log1");
    expect(remove).toHaveBeenCalled();
    expect(out).toMatchObject({ ok: true, statusCode: 200, deliveryId: "dlv-123", attempt: 4 });
  });

  it("keeps the queued retry when the receiver still fails", async () => {
    respond(500);
    const out = await retryWebhookDelivery("t1", "wh1", "log1");
    expect(out).toMatchObject({ ok: false, statusCode: 500 });
    expect(m.getJob).not.toHaveBeenCalled();
  });

  it("finds nothing for another account's webhook or log, and refuses a paused webhook", async () => {
    m.findSub.mockResolvedValueOnce(null);
    expect(await retryWebhookDelivery("t2", "wh1", "log1")).toBeNull();
    m.findLog.mockResolvedValueOnce(null);
    expect(await retryWebhookDelivery("t1", "wh1", "other")).toBeNull();
    m.findSub.mockResolvedValueOnce({ ...sub, isActive: false });
    await expect(retryWebhookDelivery("t1", "wh1", "log1")).rejects.toMatchObject({ statusCode: 409 });
    expect(m.request).not.toHaveBeenCalled();
  });
});
