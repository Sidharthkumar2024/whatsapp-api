import { createHmac } from "node:crypto";
import type { Server } from "node:http";
import express from "express";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import integrationEvents from "./integration-events.routes";

const mocks = vi.hoisted(() => ({ resolve: vi.fn(), handleWoo: vi.fn() }));

vi.mock("../services/integrationEvents.service", async (importOriginal) => {
  const original = await importOriginal<typeof import("../services/integrationEvents.service")>();
  return { ...original, resolveIntegrationForEvent: mocks.resolve, handleWooEvent: mocks.handleWoo };
});

let server: Server;
let endpoint: string;

beforeAll(async () => {
  const app = express();
  app.use(express.json({ verify: (req, _res, body) => { Object.assign(req, { rawBody: body }); } }));
  app.use(integrationEvents);
  await new Promise<void>((resolve) => { server = app.listen(0, "127.0.0.1", resolve); });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("WooCommerce test server is unavailable.");
  endpoint = `http://127.0.0.1:${address.port}/woocommerce/test-store`;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

const secret = "local-woocommerce-test-secret";
const body = JSON.stringify({ id: 7, billing: { phone: "+12025550101" } });
const signature = createHmac("sha256", secret).update(body).digest("base64");

function deliver(signed = signature) {
  return fetch(endpoint, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-wc-webhook-signature": signed,
      "x-wc-webhook-topic": "order.created",
    },
    body,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.resolve.mockResolvedValue({ id: "test-store", tenantId: "test-tenant", webhookSecret: secret, secretId: "secret-1" });
});

describe("WooCommerce webhook acknowledgement", () => {
  it("reports a failed write and accepts a replay after recovery", async () => {
    mocks.handleWoo.mockRejectedValueOnce(new Error("database unavailable"))
      .mockResolvedValueOnce({ outcome: "processed" });
    const failed = await deliver();
    expect(failed.status).toBe(503);
    expect(await failed.json()).toMatchObject({ success: false });

    const replay = await deliver();
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual({ success: true, data: { outcome: "processed" } });
    expect(mocks.handleWoo).toHaveBeenLastCalledWith(expect.objectContaining({
      tenantId: "test-tenant", integrationId: "test-store", secretId: "secret-1", topic: "order.created",
    }));
  });

  it("rejects a bad signature before processing the payload", async () => {
    expect((await deliver("invalid")).status).toBe(401);
    expect(mocks.handleWoo).not.toHaveBeenCalled();
  });
});
