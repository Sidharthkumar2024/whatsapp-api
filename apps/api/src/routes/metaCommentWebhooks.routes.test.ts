import crypto from "node:crypto";
import express, { type Request } from "express";
import type { Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ comments: vi.fn(), igDms: vi.fn(), fbDms: vi.fn() }));

vi.mock("@nexaflow/db", () => ({ prisma: {}, ConversationChannel: {}, SocialPlatform: {}, SocialAccountStatus: {} }));
vi.mock("../services/platformSettings.service", () => ({
  getMetaAppCredentials: async () => ({ appSecret: "test-secret" }),
  getMetaWebhookVerifyToken: async () => "verify",
}));
vi.mock("../services/commentAutomation.service", async (importOriginal) => ({
  ...await importOriginal<typeof import("../services/commentAutomation.service")>(),
  handleCommentEvents: m.comments,
}));
vi.mock("../services/instagram.service", async (importOriginal) => ({
  ...await importOriginal<typeof import("../services/instagram.service")>(),
  processInstagramEvents: m.igDms,
}));
vi.mock("../services/facebook.service", async (importOriginal) => ({
  ...await importOriginal<typeof import("../services/facebook.service")>(),
  processFacebookEvents: m.fbDms,
}));
vi.mock("../middleware/auth", () => ({ requireAuth: vi.fn(), requireTenantScope: vi.fn() }));

import instagramRoutes from "./instagram.routes";
import facebookRoutes from "./facebook.routes";

let server: Server;
let base: string;

beforeAll(async () => {
  const app = express();
  app.use(express.json({ verify: (req, _res, buf) => { (req as Request & { rawBody?: Buffer }).rawBody = buf; } }));
  app.use("/ig", instagramRoutes);
  app.use("/fb", facebookRoutes);
  await new Promise<void>((resolve) => { server = app.listen(0, "127.0.0.1", resolve); });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("HTTP fixture failed to start.");
  base = `http://127.0.0.1:${address.port}`;
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));
beforeEach(() => vi.clearAllMocks());

const sign = (body: string, secret = "test-secret") => `sha256=${crypto.createHmac("sha256", secret).update(body).digest("hex")}`;
const post = (path: string, payload: unknown, signature?: string) => {
  const body = JSON.stringify(payload);
  return fetch(`${base}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(signature !== undefined ? { "x-hub-signature-256": signature } : {}) },
    body,
  });
};
const flush = () => new Promise((resolve) => setTimeout(resolve, 20));

const igPayload = { entry: [{ id: "ig-1", changes: [{ field: "comments", value: { id: "c-1", text: "price?", from: { id: "u-1" }, media: { id: "m-1" } } }],
  messaging: [{ sender: { id: "u-2" }, recipient: { id: "ig-1" }, message: { mid: "signed-mid", text: "hi" } }] }] };
const fbPayload = { entry: [{ id: "page-1", changes: [{ field: "feed", value: { item: "comment", verb: "add", comment_id: "p_c1", post_id: "p_1", message: "price", from: { id: "u-3" } } }] }] };

describe("Meta comment webhooks", () => {
  it.each(["/ig/webhook", "/fb/webhook"])("%s refuses unsigned or wrongly signed posts", async (path) => {
    expect((await post(path, igPayload)).status).toBe(403);
    expect((await post(path, igPayload, sign(JSON.stringify(igPayload), "other"))).status).toBe(403);
    await flush();
    expect(m.comments).not.toHaveBeenCalled();
    expect(m.igDms).not.toHaveBeenCalled();
    expect(m.fbDms).not.toHaveBeenCalled();
  });

  it("sends Instagram comments to Comment to DM and DMs to the DM rules", async () => {
    const res = await post("/ig/webhook", igPayload, sign(JSON.stringify(igPayload)));
    expect(res.status).toBe(200);
    await flush();
    expect(m.comments).toHaveBeenCalledWith([expect.objectContaining({ platform: "INSTAGRAM", commentId: "c-1", postId: "m-1" })]);
    expect(m.igDms).toHaveBeenCalledWith([expect.objectContaining({ trigger: "DM", senderId: "u-2" })]);
  });

  it("sends Facebook Page comments to Comment to DM", async () => {
    const res = await post("/fb/webhook", fbPayload, sign(JSON.stringify(fbPayload)));
    expect(res.status).toBe(200);
    await flush();
    expect(m.comments).toHaveBeenCalledWith([expect.objectContaining({ platform: "FACEBOOK", commentId: "p_c1" })]);
  });
});

it.each(["/ig/webhook", "/fb/webhook"])("%s returns a retryable failure if durable message ingestion fails", async path => {
  const payload = path.startsWith("/ig") ? igPayload : { entry: [{ id: "page-1", messaging: [{ sender: { id: "user" }, recipient: { id: "page-1" }, message: { mid: "signed-mid", text: "hi" } }] }] };
  (path.startsWith("/ig") ? m.igDms : m.fbDms).mockRejectedValueOnce(new Error("database unavailable"));
  expect((await post(path, payload, sign(JSON.stringify(payload)))).status).toBe(503);
});
