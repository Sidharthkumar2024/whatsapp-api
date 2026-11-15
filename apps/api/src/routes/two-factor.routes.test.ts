import type { Server } from "node:http";
import express, { type NextFunction, type Request, type Response } from "express";
import QRCode from "qrcode";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import router from "./two-factor.routes";

const beginEnrollment = vi.hoisted(() => vi.fn());
vi.mock("../services/twoFactor.service", () => ({ beginEnrollment }));
vi.mock("../services/audit.service", () => ({}));
vi.mock("../services/securityNotifications.service", () => ({}));
vi.mock("../middleware/auth", () => ({
  requireAuth: (req: Request, res: Response, next: NextFunction) => {
    if (req.get("authorization") !== "Bearer fixture") {
      res.sendStatus(401);
      return;
    }
    Object.assign(req, { userId: "authenticated-user" });
    next();
  },
}));

const enrollment = {
  secret: "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ",
  otpauthUrl: "otpauth://totp/NexaFlow:test%40example.test?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=NexaFlow",
};
let server: Server;
let url: string;

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use("/api/v1/2fa", router);
  await new Promise<void>((resolve) => { server = app.listen(0, "127.0.0.1", resolve); });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Two-factor HTTP fixture did not start.");
  url = `http://127.0.0.1:${address.port}/api/v1/2fa/enroll`;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));
beforeEach(() => {
  vi.restoreAllMocks();
  beginEnrollment.mockReset().mockResolvedValue(enrollment);
});

function enroll() {
  return fetch(url, {
    method: "POST",
    headers: { authorization: "Bearer fixture", "content-type": "application/json" },
    body: JSON.stringify({ userId: "other-user" }),
  });
}

describe("authenticator enrollment QR", () => {
  it("rejects anonymous enrollment before generating a secret", async () => {
    expect((await fetch(url, { method: "POST" })).status).toBe(401);
    expect(beginEnrollment).not.toHaveBeenCalled();
  });

  it("returns a private PNG for the authenticated user's original setup link", async () => {
    const response = await enroll();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const { success, data } = await response.json();
    expect(success).toBe(true);
    expect(data).toMatchObject(enrollment);
    expect(data.qrCodeDataUrl).toMatch(/^data:image\/png;base64,/);
    expect(data.qrCodeDataUrl).toBe(await QRCode.toDataURL(enrollment.otpauthUrl, { margin: 4, scale: 5 }));
    expect(beginEnrollment).toHaveBeenCalledWith("authenticated-user");
  });

  it("keeps the manual setup key and link if PNG generation fails", async () => {
    vi.spyOn(QRCode, "toDataURL").mockRejectedValueOnce(new Error("Image generation failed"));
    const response = await enroll();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ success: true, data: { ...enrollment, qrCodeDataUrl: null } });
  });
});
