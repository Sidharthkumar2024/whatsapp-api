import express, { type ErrorRequestHandler } from "express";
import { type Server } from "node:http";
import { ApiError } from "@nexaflow/shared";
import { afterAll, beforeAll, expect, it } from "vitest";
import { telegramWebhookJson } from "./telegramWebhookJson";

let server: Server;
let url: string;
beforeAll(async () => {
  const app = express();
  app.post("/telegram", telegramWebhookJson, (req, res) => res.json(req.body));
  const errors: ErrorRequestHandler = (error, _req, res, _next) => {
    res.status(error instanceof ApiError ? error.statusCode : 500).json({ message: error.message });
  };
  app.use(errors);
  await new Promise<void>(resolve => { server = app.listen(0, "127.0.0.1", resolve); });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Parser fixture did not start.");
  url = `http://127.0.0.1:${address.port}/telegram`;
});
afterAll(() => new Promise<void>(resolve => server.close(() => resolve())));
it("accepts a bounded JSON update", async () => {
  const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: '{"update_id":7}' });
  expect(response.status).toBe(200); expect(await response.json()).toEqual({ update_id: 7 });
});
it("rejects more than 128 KiB before downstream processing", async () => {
  const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ data: "x".repeat(128 * 1024) }) });
  expect(response.status).toBe(413); expect(await response.json()).toEqual({ message: "Telegram update is too large." });
});
it("reports malformed JSON without reflecting its contents", async () => {
  const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: '{"secret":"synthetic-parser-canary",bad}' });
  expect(response.status).toBe(400); expect(await response.json()).toEqual({ message: "Invalid Telegram webhook JSON." });
});
