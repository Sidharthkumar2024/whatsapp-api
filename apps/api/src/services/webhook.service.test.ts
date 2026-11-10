import { createHmac } from "node:crypto";
import { EventEmitter } from "node:events";
import { createServer } from "node:http";
import type { RequestOptions } from "node:https";
import { Readable } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emitWebhookEvent, startWebhookWorker, stopWebhookWorker } from "./webhook.service";

const mocks = vi.hoisted(() => ({
  subscriptions: vi.fn(),
  createLog: vi.fn(),
  findLog: vi.fn(),
  updateLog: vi.fn(),
  findSubscription: vi.fn(),
  addJob: vi.fn(),
  createWorker: vi.fn(),
  lookup: vi.fn(),
  request: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    $queryRaw: async () => [{ "?column?": 1 }],
    webhook: { findMany: mocks.subscriptions, findUnique: mocks.findSubscription },
    webhookLog: { create: mocks.createLog, findUnique: mocks.findLog, update: mocks.updateLog },
  },
}));

vi.mock("../lib/queue", () => ({
  getQueueConnection: () => ({}),
  getWebhookQueue: () => ({ add: mocks.addJob }),
  makeBullJobId: (_name: string, id: string) => id,
  QueueNames: { WEBHOOK_DELIVERY: "webhook" },
  trackWorker: () => {},
}));

vi.mock("bullmq", async (importOriginal) => ({
  ...await importOriginal<typeof import("bullmq")>(),
  Worker: class {
    constructor(queueName: string, processor: unknown) {
      mocks.createWorker(queueName, processor);
    }
    on() {}
    async close() {}
  },
}));

vi.mock("node:dns/promises", () => ({ lookup: mocks.lookup }));
vi.mock("node:https", () => ({ request: mocks.request }));

const url = "https://outbound.example.test:8443/hook?workspace=demo";
const subscription = { id: "webhook-1", url, secret: "test-secret", isActive: true };
const publicAddresses = [
  { address: "93.184.216.34", family: 4 },
  { address: "2606:4700::1111", family: 6 },
];

function respond(statusCode: number, text: string, headers: Record<string, string> = {}) {
  const lookupResult = vi.fn();
  const sentBody = vi.fn();
  mocks.request.mockImplementation((destination: URL, options: RequestOptions, onResponse) => {
    options.lookup?.(destination.hostname, { all: true }, lookupResult);
    return Object.assign(new EventEmitter(), {
      end(body: string) {
        sentBody(body);
        onResponse(Object.assign(Readable.from([text]), { statusCode, headers }));
      },
    });
  });
  return { lookupResult, sentBody };
}

describe("outbound webhook destination", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.createLog.mockResolvedValue({ id: "attempt-1" });
  });

  afterEach(stopWebhookWorker);

  it("does not connect to a loopback receiver saved before validation", async () => {
    let requests = 0;
    const receiver = createServer((_req, res) => {
      requests += 1;
      res.end("internal service");
    });
    await new Promise<void>((resolve) => receiver.listen(0, "127.0.0.1", resolve));
    try {
      const address = receiver.address();
      if (!address || typeof address === "string") throw new Error("Loopback fixture failed to start.");
      mocks.subscriptions.mockResolvedValue([
        { id: "webhook-1", url: `http://127.0.0.1:${address.port}/hook`, secret: "test-secret" },
      ]);

      await emitWebhookEvent("tenant-a", "LEAD_CREATED", { id: "lead-1" });

      expect(requests).toBe(0);
      expect(mocks.createLog).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ webhookId: "webhook-1", statusCode: null, attempt: 1 }),
      }));
    } finally {
      await new Promise<void>((resolve) => receiver.close(() => resolve()));
    }
  });

  it("uses only the vetted DNS answer and preserves the signed HTTPS POST", async () => {
    mocks.subscriptions.mockResolvedValue([subscription]);
    mocks.lookup.mockResolvedValueOnce(publicAddresses);
    mocks.lookup.mockResolvedValueOnce([{ address: "127.0.0.1", family: 4 }]);
    const { lookupResult, sentBody } = respond(204, "");

    await emitWebhookEvent("tenant-a", "LEAD_CREATED", { name: "Asha ♡" });

    expect(mocks.lookup).toHaveBeenCalledTimes(1);
    expect(mocks.lookup).toHaveBeenCalledWith("outbound.example.test", { all: true });
    expect(lookupResult).toHaveBeenCalledWith(null, publicAddresses);
    const [destination, options] = mocks.request.mock.calls[0];
    const body = sentBody.mock.calls[0][0];
    expect(destination.href).toBe(url);
    expect(options).toMatchObject({
      agent: false,
      method: "POST",
      rejectUnauthorized: true,
      headers: {
        "Content-Type": "application/json",
        "Content-Length": Buffer.byteLength(body, "utf8"),
        "X-NexaFlow-Signature": `sha256=${createHmac("sha256", subscription.secret).update(body).digest("hex")}`,
      },
    });
    expect(JSON.parse(body)).toMatchObject({ tenantId: "tenant-a", event: "LEAD_CREATED", data: { name: "Asha ♡" } });
    expect(mocks.createLog).not.toHaveBeenCalled();
  });

  it("logs a redirect without following its Location", async () => {
    mocks.subscriptions.mockResolvedValue([subscription]);
    mocks.lookup.mockResolvedValue(publicAddresses);
    respond(307, "redirecting", { location: "https://169.254.169.254/latest/meta-data/" });

    await emitWebhookEvent("tenant-a", "LEAD_CREATED", { id: "lead-1" });

    expect(mocks.request).toHaveBeenCalledTimes(1);
    expect(mocks.createLog).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ statusCode: 307, response: "redirecting", error: "HTTP 307" }),
    }));
    expect(mocks.addJob).toHaveBeenCalledTimes(1);
  });

  it("closes an upgraded connection and continues delivering other subscriptions", async () => {
    mocks.subscriptions.mockResolvedValue([subscription, { ...subscription, id: "webhook-2" }]);
    mocks.lookup.mockResolvedValue(publicAddresses);
    const socket = { destroy: vi.fn() };
    respond(204, "");
    mocks.request.mockImplementationOnce(() => {
      const outgoing = new EventEmitter();
      return Object.assign(outgoing, {
        end() {
          outgoing.emit("upgrade", { statusCode: 101 }, socket);
        },
      });
    });

    await emitWebhookEvent("tenant-a", "LEAD_CREATED", { id: "lead-1" });

    expect(socket.destroy).toHaveBeenCalledTimes(1);
    expect(mocks.request).toHaveBeenCalledTimes(2);
    expect(mocks.createLog).toHaveBeenCalledTimes(1);
    expect(mocks.createLog).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ webhookId: subscription.id, statusCode: 101, error: "HTTP 101" }),
    }));
  });

  it("preserves a successful receiver status when its diagnostic response body fails", async () => {
    mocks.subscriptions.mockResolvedValue([subscription]);
    mocks.lookup.mockResolvedValue(publicAddresses);
    mocks.request.mockImplementation((_destination, _options, onResponse) =>
      Object.assign(new EventEmitter(), {
        end() {
          const response = new Readable({
            read() { this.destroy(new Error("Receiver truncated the body.")); },
          });
          onResponse(Object.assign(response, { statusCode: 200 }));
        },
      }),
    );

    await emitWebhookEvent("tenant-a", "LEAD_CREATED", { id: "lead-1" });

    expect(mocks.request).toHaveBeenCalledTimes(1);
    expect(mocks.createLog).not.toHaveBeenCalled();
    expect(mocks.addJob).not.toHaveBeenCalled();
  });

  it("rejects a persisted URL that resolves privately on retry", async () => {
    mocks.subscriptions.mockResolvedValue([subscription]);
    mocks.lookup.mockResolvedValueOnce(publicAddresses);
    mocks.lookup.mockResolvedValueOnce([{ address: "::ffff:10.0.0.1", family: 6 }]);
    respond(503, "try again");
    await emitWebhookEvent("tenant-a", "LEAD_CREATED", { id: "lead-1" });
    const firstLog = mocks.createLog.mock.calls[0][0].data;
    mocks.findLog.mockResolvedValue({ id: "attempt-1", ...firstLog });
    mocks.findSubscription.mockResolvedValue(subscription);
    await startWebhookWorker();
    const retry = mocks.createWorker.mock.calls[0][1];

    await expect(retry({ data: { webhookLogId: "attempt-1" }, attemptsMade: 0 })).rejects.toThrow(/public IP/);

    expect(mocks.lookup).toHaveBeenCalledTimes(2);
    expect(mocks.request).toHaveBeenCalledTimes(1);
    expect(mocks.updateLog).toHaveBeenCalledWith({
      where: { id: "attempt-1" },
      data: expect.objectContaining({ statusCode: null, error: expect.stringMatching(/public IP/), attempt: 2 }),
    });
  });
});
