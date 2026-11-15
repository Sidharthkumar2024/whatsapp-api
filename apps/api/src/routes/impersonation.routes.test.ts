// Tests for the impersonation route layer.
//
// The schema checks mirror the routes. The HTTP regression mounts the
// production impersonation guard ahead of a case-insensitive route.

import express, { type NextFunction, type Request, type Response } from "express";
import type { Server } from "node:http";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { blockDangerousImpersonationActions, type RequestWithAuth } from "../middleware/auth";

vi.mock("../services/auth.service", () => ({ authService: {} }));

const startSchema = z.object({
  targetTenantId: z.string().min(1),
  targetUserId: z.string().min(1).optional(),
  reason: z.string().trim().min(1).max(280).optional(),
});

function isImpersonating(req: {
  impersonating?: boolean;
  actorUserId?: string;
}) {
  return Boolean(req.impersonating && req.actorUserId);
}

describe("startSchema", () => {
  it("accepts the minimal valid body", () => {
    expect(() =>
      startSchema.parse({ targetTenantId: "t_42" }),
    ).not.toThrow();
  });

  it("accepts an explicit target user + reason", () => {
    const parsed = startSchema.parse({
      targetTenantId: "t_42",
      targetUserId: "user_99",
      reason: "Customer support ticket #12345",
    });
    expect(parsed).toEqual({
      targetTenantId: "t_42",
      targetUserId: "user_99",
      reason: "Customer support ticket #12345",
    });
  });

  it("rejects empty targetTenantId", () => {
    expect(() => startSchema.parse({ targetTenantId: "" })).toThrow();
  });

  it("trims and rejects whitespace-only reason", () => {
    expect(() =>
      startSchema.parse({ targetTenantId: "t_42", reason: "   " }),
    ).toThrow();
  });

  it("trims a valid reason", () => {
    const parsed = startSchema.parse({
      targetTenantId: "t_42",
      reason: "  legit reason  ",
    });
    expect(parsed.reason).toBe("legit reason");
  });

  it("rejects oversized reason (>280)", () => {
    expect(() =>
      startSchema.parse({ targetTenantId: "t_42", reason: "x".repeat(281) }),
    ).toThrow();
  });

  it("strips arbitrary unknown fields", () => {
    const parsed = startSchema.parse({
      targetTenantId: "t_42",
      // Trying to bypass — these can't override the JWT-derived actor.
      actorUserId: "evil",
      actorRole: "BUSINESS_ADMIN",
    });
    expect("actorUserId" in parsed).toBe(false);
    expect("actorRole" in parsed).toBe(false);
  });
});

describe("/exit recognition", () => {
  it("requires both impersonating=true AND actorUserId set", () => {
    expect(isImpersonating({ impersonating: true, actorUserId: "a_1" })).toBe(
      true,
    );
  });

  it("returns false when actorUserId is missing (defense in depth)", () => {
    // impersonating=true without actorUserId would be an invalid token
    // shape — this isn't reachable in practice but the route checks both.
    expect(isImpersonating({ impersonating: true })).toBe(false);
  });

  it("returns false when impersonating flag is missing", () => {
    expect(isImpersonating({ actorUserId: "a_1" })).toBe(false);
  });

  it("returns false on a fully empty request shape", () => {
    expect(isImpersonating({})).toBe(false);
  });

  it("returns false when both flags say no", () => {
    expect(
      isImpersonating({ impersonating: false, actorUserId: undefined }),
    ).toBe(false);
  });
});

it("blocks impersonated billing mutations using real Express path matching", async () => {
  const app = express();
  let writes = 0;
  app.use((req: RequestWithAuth, _res, next) => {
    req.impersonating = req.get("x-impersonating") === "true";
    next();
  });
  app.use(blockDangerousImpersonationActions);
  app.post("/api/v1/billing/plan-change-requests", (_req, res) => {
    writes++;
    res.sendStatus(204);
  });
  app.post("/api/v1/admin/impersonate/exit", (_req, res) => res.sendStatus(204));
  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (error instanceof ApiError) return res.status(error.statusCode).json({ code: error.code });
    res.sendStatus(500);
  });

  const server = await new Promise<Server>(resolve => {
    const instance = app.listen(0, "127.0.0.1", () => resolve(instance));
  });
  try {
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Impersonation fixture did not start.");
    const origin = `http://127.0.0.1:${address.port}`;
    const post = (path: string, impersonating: boolean) => fetch(`${origin}${path}`, {
      method: "POST", headers: { "x-impersonating": String(impersonating) },
    });

    for (const path of ["/api/v1/billing/plan-change-requests", "/API/v1/Billing/Plan-Change-Requests"]) {
      const blocked = await post(path, true);
      expect(blocked.status).toBe(403);
      expect(await blocked.json()).toEqual({ code: ErrorCodes.IMPERSONATION_BLOCKED });
    }
    expect(writes).toBe(0);
    expect((await post("/API/v1/Billing/Plan-Change-Requests", false)).status).toBe(204);
    expect((await post("/API/v1/Admin/Impersonate/Exit", true)).status).toBe(204);
    expect(writes).toBe(1);
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});
