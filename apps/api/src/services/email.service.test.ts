import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildPasswordResetEmail, buildVerifyEmailEmail, buildWelcomeEmail, sendEmail } from "./email.service";

const mocks = vi.hoisted(() => ({
  getActiveSmtpCreds: vi.fn(), sendMail: vi.fn(),
  activePartnerSmtpFor: vi.fn(), sendViaPartnerSmtp: vi.fn(), recordPartnerSmtpFailure: vi.fn(),
  requiresPartnerAppSmtp: vi.fn(),
}));
vi.mock("nodemailer", () => ({ default: { createTransport: () => ({ sendMail: mocks.sendMail }) } }));
vi.mock("./smtpConfig.service", () => ({ getActiveSmtpCreds: mocks.getActiveSmtpCreds }));
vi.mock("./emailDomain.service", () => ({ getVerifiedTenantSender: vi.fn().mockResolvedValue(null) }));
vi.mock("./partnerSmtp.service", () => ({
  activePartnerSmtpFor: mocks.activePartnerSmtpFor,
  sendViaPartnerSmtp: mocks.sendViaPartnerSmtp,
  recordPartnerSmtpFailure: mocks.recordPartnerSmtpFailure,
  requiresPartnerAppSmtp: mocks.requiresPartnerAppSmtp,
}));

const otp = { to: "user@example.test", subject: "Two-factor code", text: "One-time code: 921084", authentication: true };

beforeEach(() => {
  vi.stubEnv("NODE_ENV", "production");
  mocks.getActiveSmtpCreds.mockReset().mockResolvedValue(null);
  mocks.sendMail.mockReset();
  mocks.activePartnerSmtpFor.mockReset().mockResolvedValue(null);
  mocks.sendViaPartnerSmtp.mockReset();
  mocks.recordPartnerSmtpFailure.mockReset();
  mocks.requiresPartnerAppSmtp.mockReset().mockResolvedValue(false);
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

describe("partner SMTP", () => {
  const partner = {
    partnerTenantId: "p1", host: "smtp.partner.test", port: 587, secure: false,
    user: "u", pass: "partner-secret", fromEmail: "hi@partner.test", fromName: "Partner",
  };
  const platform = { host: "smtp.example.test", port: 587, secure: false, user: "f", pass: "f", fromName: "NexaFlow", fromEmail: "auth@example.test" };

  it("keeps branded app email on the partner sender when that sender is unavailable", async () => {
    mocks.requiresPartnerAppSmtp.mockResolvedValue(true);
    mocks.activePartnerSmtpFor.mockResolvedValue(partner);
    mocks.sendViaPartnerSmtp.mockRejectedValue(new Error("Temporary SMTP interruption"));
    mocks.getActiveSmtpCreds.mockResolvedValue(platform);
    await expect(sendEmail({ ...otp, tenantId: "customer-1", brandedAuthentication: true }))
      .rejects.toThrow("Branded authentication email requires working partner SMTP.");
    expect(mocks.recordPartnerSmtpFailure).toHaveBeenCalledWith("p1", expect.any(Error), partner.pass);
    expect(mocks.getActiveSmtpCreds).not.toHaveBeenCalled();
  });

  it("sends a customer's email through its partner's server", async () => {
    mocks.activePartnerSmtpFor.mockResolvedValue(partner);
    mocks.getActiveSmtpCreds.mockResolvedValue(platform);
    await sendEmail({ ...otp, tenantId: "customer-1" });
    expect(mocks.activePartnerSmtpFor).toHaveBeenCalledWith("customer-1");
    expect(mocks.sendViaPartnerSmtp).toHaveBeenCalledWith(partner, expect.objectContaining({ to: otp.to, text: otp.text }));
    expect(mocks.sendMail).not.toHaveBeenCalled();
  });

  it("falls back to platform delivery and records the failure without the password", async () => {
    mocks.activePartnerSmtpFor.mockResolvedValue(partner);
    mocks.sendViaPartnerSmtp.mockRejectedValue(new Error("535 auth failed"));
    mocks.getActiveSmtpCreds.mockResolvedValue(platform);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await sendEmail({ ...otp, tenantId: "customer-1" });
    expect(mocks.recordPartnerSmtpFailure).toHaveBeenCalledWith("p1", expect.any(Error), "partner-secret");
    expect(mocks.sendMail).toHaveBeenCalledWith(expect.objectContaining({ text: otp.text }));
    expect(warn.mock.calls.flat().join(" ")).not.toContain("partner-secret");
  });
});

describe("durable subscription email delivery", () => {
  const notice = { to: "owner@example.test", subject: "Plan active", text: "Your plan is active.", requireDelivery: true, idempotencyKey: "subscription-fixture" };

  it("persists a stable provider identity across sends and rejects a provider failure", async () => {
    vi.stubEnv("EMAIL_PROVIDER", "resend");
    vi.stubEnv("RESEND_API_KEY", "fixture");
    const fetch = vi.fn().mockResolvedValue(new Response(null, { status: 503 }));
    vi.stubGlobal("fetch", fetch);
    await expect(sendEmail(notice)).rejects.toThrow(/rejected delivery/i);
    expect(fetch).toHaveBeenCalledWith("https://api.resend.com/emails", expect.objectContaining({
      headers: expect.objectContaining({ "Idempotency-Key": notice.idempotencyKey }),
    }));
  });

  it("does not treat console output as durable delivery", async () => {
    vi.stubEnv("EMAIL_PROVIDER", "console");
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    await expect(sendEmail(notice)).rejects.toThrow(/transport is not configured/i);
    expect(log).not.toHaveBeenCalled();
  });
});

describe("marketing transport acceptance and final claim guard", () => {
  const mail = { to: "asha@example.test", tenantId: "workspace", subject: "Offer", text: "Offer", requireDelivery: true, noTransportFallback: true, headers: { "List-Unsubscribe": "<https://api.example.test/unsubscribe>" } };
  const platform = { host: "smtp.example.test", port: 587, secure: false, user: "f", pass: "f", fromName: "Nexa Flow", fromEmail: "sender@example.test" };
  it("checks the claim before SMTP write and requires the exact accepted recipient", async () => {
    mocks.getActiveSmtpCreds.mockResolvedValue(platform);
    const guard = vi.fn(async () => { expect(mocks.sendMail).not.toHaveBeenCalled(); });
    mocks.sendMail.mockResolvedValue({ accepted: [mail.to], rejected: [] });
    await sendEmail({ ...mail, beforeSend: guard }); expect(guard).toHaveBeenCalledOnce();
    expect(mocks.sendMail).toHaveBeenCalledWith(expect.objectContaining({ headers: mail.headers }));
    mocks.sendMail.mockResolvedValue({ accepted: [], rejected: [mail.to] });
    await expect(sendEmail(mail)).rejects.toThrow(/rejected this recipient/i);
    mocks.sendMail.mockResolvedValue({ accepted: [] });
    await expect(sendEmail(mail)).rejects.toThrow(/did not confirm acceptance/i);
  });
  it("does not fall back to platform SMTP after an uncertain partner write", async () => {
    mocks.activePartnerSmtpFor.mockResolvedValue({ partnerTenantId: "partner", host: "smtp.partner.test", port: 587, secure: false, user: "u", pass: "secret", fromEmail: "sender@partner.test", fromName: "Partner" });
    mocks.sendViaPartnerSmtp.mockRejectedValue(new Error("Acknowledgement lost")); mocks.getActiveSmtpCreds.mockResolvedValue(platform);
    await expect(sendEmail(mail)).rejects.toThrow("Acknowledgement lost"); expect(mocks.getActiveSmtpCreds).not.toHaveBeenCalled(); expect(mocks.sendMail).not.toHaveBeenCalled();
  });
  it("requires Resend acknowledgement and sends nothing after final guard rejection", async () => {
    vi.stubEnv("EMAIL_PROVIDER", "resend"); vi.stubEnv("RESEND_API_KEY", "fixture");
    const fetch = vi.fn().mockResolvedValue(new Response("{}", { status: 200 })); vi.stubGlobal("fetch", fetch);
    await expect(sendEmail(mail)).rejects.toThrow(/did not confirm acceptance/i);
    fetch.mockClear(); await expect(sendEmail({ ...mail, beforeSend: async () => { throw new Error("Recipient opted out"); } })).rejects.toThrow("Recipient opted out"); expect(fetch).not.toHaveBeenCalled();
    fetch.mockResolvedValue(new Response('{"id":"confirmed-email"}', { status: 200 })); await expect(sendEmail(mail)).resolves.toBeUndefined();
  });
});

describe("account email templates", () => {
  it.each([
    { build: buildVerifyEmailEmail, route: "verify-email", expiry: "24 hours" },
    { build: buildPasswordResetEmail, route: "reset-password", expiry: "30 minutes" },
  ])("preserves the $route link and expiry in text and HTML", ({ build, route, expiry }) => {
    const url = `https://example.test/${route}?token=example&plan="GROWTH"`;
    const result = build("user@example.test", url);
    expect(result.text).toContain(url);
    expect(result.text).toContain(expiry);
    expect(result.html).toContain(expiry);
    expect(result.html).toContain("Nexa Flow by Nexadly");
    expect(result.html).toContain(`href="https://example.test/${route}?token=example&amp;plan=&quot;GROWTH&quot;"`);
  });

  it("thanks the new account owner and escapes their names while retaining setup links", () => {
    const result = buildWelcomeEmail({
      to: "user@example.test",
      recipientName: '<img src="x">',
      tenantName: "A & B's Salon",
      appUrl: "https://whatsapp.example.test/",
    });
    expect(result.subject).toBe("Thanks for signing up for Nexa Flow");
    expect(result.text).toContain("A & B's Salon");
    expect(result.html).toContain("&lt;img src=&quot;x&quot;&gt;");
    expect(result.html).toContain("A &amp; B&#39;s Salon");
    expect(result.html).not.toContain("<img");
    for (const route of ["whatsapp-settings", "contacts", "ai-agents", "onboarding", "dashboard/support"]) {
      const url = `https://whatsapp.example.test/${route}`;
      expect(result.text).toContain(url);
      expect(result.html).toContain(`href="${url}"`);
    }
    expect(result.html).not.toContain("Reply to this email");
  });
});
