import express from "express";
import type { Server } from "node:http";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

vi.mock("../lib/observability", () => ({ captureException: vi.fn() }));
import { Prisma } from "@nexaflow/db";
import { errorHandler } from "./errorHandler";
import { jsonBody, rejectNulCharacters } from "./requestInput";

let server: Server; let base = "";
beforeAll(async () => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  const app = express();
  app.use(jsonBody, rejectNulCharacters);
  app.get("/race/:code", (req, _res, next) => next(new Prisma.PrismaClientKnownRequestError("race", { code: req.params.code, clientVersion: "test" })));
  app.use((req, res, next) => (req.method === "POST" ? res.json({ body: req.body, raw: (req as unknown as { rawBody: Buffer }).rawBody.length }) : next()));
  app.get("*", (_req, res) => { res.json({ ok: true }); });
  app.use(errorHandler);
  await new Promise<void>((resolve) => { server = app.listen(0, "127.0.0.1", resolve); });
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));
const post = (path: string, body: string) => fetch(base + path, { method: "POST", headers: { "Content-Type": "application/json" }, body });

it("answers broken and oversized bodies as the caller's error", async () => {
  expect((await post("/api/v1/contacts", '{"a":')).status).toBe(400);
  expect((await post("/api/v1/contacts", JSON.stringify({ a: "x".repeat(1_500_000) }))).status).toBe(413);
});

it("accepts a 3 MB Meta webhook batch and a 2 MB quick-reply file", async () => {
  expect((await post("/webhooks/whatsapp", JSON.stringify({ a: "x".repeat(3_000_000) }))).status).toBe(200);
  expect((await post("/api/v1/canned-replies/import", JSON.stringify({ csv: "x".repeat(2_000_000) }))).status).toBe(200);
});

it("refuses NUL in an address and drops it from a body without touching the signed bytes", async () => {
  expect((await fetch(`${base}/api/v1/contacts/%00`)).status).toBe(400);
  const sent = '{"name":"A\\u0000sha","tags":["x\\u0000"]}';
  expect(await (await post("/webhooks/whatsapp", sent)).json()).toEqual({ body: { name: "Asha", tags: ["x"] }, raw: sent.length });
});

it.each([["P2002", 409], ["P2025", 404], ["P2003", 409], ["P2034", 409], ["P2010", 500]] as const)("maps database race %s to %i", async (code, status) => {
  expect((await fetch(`${base}/race/${code}`)).status).toBe(status);
});
