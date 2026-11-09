import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sendEmail } from "./email.service";

const mocks = vi.hoisted(() => ({ getActiveSmtpCreds: vi.fn(), sendMail: vi.fn() }));
vi.mock("nodemailer", () => ({ default: { createTransport: () => ({ sendMail: mocks.sendMail }) } }));
vi.mock("./smtpConfig.service", () => ({ getActiveSmtpCreds: mocks.getActiveSmtpCreds }));

const otp = { to: "user@example.test", subject: "Two-factor code", text: "One-time code: 921084", authentication: true };

beforeEach(() => {
  vi.stubEnv("NODE_ENV", "production");
  mocks.getActiveSmtpCreds.mockReset().mockResolvedValue(null);
  mocks.sendMail.mockReset();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("authentication email delivery", () => {
  it("refuses production console delivery while ordinary email retains its fallback", async () => {
    vi.stubEnv("EMAIL_PROVIDER", "console");
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    await expect(sendEmail(otp)).rejects.toThrow("Authentication email delivery failed.");
    expect(log).not.toHaveBeenCalled();
    await expect(sendEmail({ ...otp, text: "Ordinary content", authentication: false })).resolves.toBeUndefined();
    expect(log).toHaveBeenCalledWith("Ordinary content");
  });

  it("does not echo a failed provider response or print the OTP", async () => {
    vi.stubEnv("EMAIL_PROVIDER", "resend");
    vi.stubEnv("RESEND_API_KEY", "fixture");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(otp.text, { status: 503 })));
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(sendEmail(otp)).rejects.toThrow("Authentication email delivery failed.");
    expect(log).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });

  it("uses configured SMTP and rejects a provider failure without fallback", async () => {
    mocks.getActiveSmtpCreds.mockResolvedValue({
      host: "smtp.example.test", port: 587, secure: false,
      user: "fixture", pass: "fixture", fromName: "NexaFlow", fromEmail: "auth@example.test",
    });
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await expect(sendEmail(otp)).resolves.toBeUndefined();
    expect(mocks.sendMail).toHaveBeenCalledWith(expect.objectContaining({ text: otp.text }));
    mocks.sendMail.mockRejectedValueOnce(new Error(otp.text));
    await expect(sendEmail(otp)).rejects.toThrow("Authentication email transport is unavailable.");
    expect(log).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });
});
