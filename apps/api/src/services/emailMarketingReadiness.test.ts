import { afterEach, beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ partner: vi.fn(), platform: vi.fn(), sender: vi.fn(), transport: vi.fn(), fetch: vi.fn() }));
vi.mock("./partnerSmtp.service", () => ({ activePartnerSmtpFor: m.partner }));
vi.mock("./smtpConfig.service", () => ({ getActiveSmtpCreds: m.platform }));
vi.mock("./emailDomain.service", () => ({ getVerifiedTenantSender: m.sender }));
vi.mock("nodemailer", () => ({ default: { createTransport: m.transport } }));
import { getMarketingEmailReadiness } from "./email.service";

beforeEach(() => {
  vi.resetAllMocks(); m.partner.mockResolvedValue(null); m.platform.mockResolvedValue(null); m.sender.mockResolvedValue(null);
  for (const name of ["SMTP_HOST", "SMTP_USER", "SMTP_PASSWORD", "SMTP_PASS", "RESEND_API_KEY"]) vi.stubEnv(name, "");
  vi.stubEnv("EMAIL_PROVIDER", "console"); vi.stubEnv("SMTP_PORT", "587"); vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("API_URL", "https://api.example.test"); vi.stubEnv("EMAIL_UNSUBSCRIBE_SECRET", "fixture-unsubscribe-signing-key");
  vi.stubGlobal("fetch", m.fetch);
});
afterEach(() => { expect(m.fetch).not.toHaveBeenCalled(); expect(m.transport).not.toHaveBeenCalled(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
it("follows enabled verified partner SMTP precedence without exposing credentials or a foreign workspace lookup", async () => {
  m.partner.mockResolvedValue({ host: "private-host", user: "private-user", pass: "private-password" });
  const result = await getMarketingEmailReadiness("owned-workspace");
  expect(result).toMatchObject({ configured: true, transport: "PARTNER_SMTP", senderPolicy: "PARTNER", reason: null, deliveryVerified: false });
  expect(m.partner).toHaveBeenCalledWith("owned-workspace"); expect(m.platform).not.toHaveBeenCalled(); expect(m.sender).not.toHaveBeenCalled();
  expect(JSON.stringify(result)).not.toMatch(/private-host|private-user|private-password/);
});
it("uses platform SMTP before env settings and applies only the current verified workspace sender", async () => {
  m.platform.mockResolvedValue({ host: "private-host", user: "private-user", pass: "private-password" });
  m.sender.mockResolvedValue({ address: "private-workspace@example.test", name: "Private name" }); vi.stubEnv("EMAIL_PROVIDER", "resend");
  const result = await getMarketingEmailReadiness("workspace");
  expect(result).toMatchObject({ configured: true, transport: "PLATFORM_SMTP", senderPolicy: "WORKSPACE_VERIFIED", deliveryVerified: false });
  expect(m.sender).toHaveBeenCalledWith("workspace"); expect(JSON.stringify(result)).not.toMatch(/private-/);
});
it("uses the platform sender when the existing verified-sender policy returns no current verification", async () => {
  m.platform.mockResolvedValue({ host: "smtp.fixture", pass: "secret" });
  expect(await getMarketingEmailReadiness("workspace")).toMatchObject({ configured: true, senderPolicy: "PLATFORM" });
});
it("recognizes complete env SMTP without opening a connection and rejects a partial or invalid-port configuration", async () => {
  vi.stubEnv("EMAIL_PROVIDER", "smtp"); vi.stubEnv("SMTP_HOST", "private-env-host"); vi.stubEnv("SMTP_USER", "private-env-user"); vi.stubEnv("SMTP_PASSWORD", "private-env-password");
  expect(await getMarketingEmailReadiness("workspace")).toMatchObject({ configured: true, transport: "ENV_SMTP", deliveryVerified: false });
  vi.stubEnv("SMTP_PASSWORD", ""); expect(await getMarketingEmailReadiness("workspace")).toMatchObject({ configured: false, reason: "TRANSPORT_NOT_CONFIGURED" });
  vi.stubEnv("SMTP_PASSWORD", "secret"); vi.stubEnv("SMTP_PORT", "NaN"); expect(await getMarketingEmailReadiness("workspace")).toMatchObject({ configured: false });
});
it("recognizes configured Resend but never labels it delivered or attempts provider verification", async () => {
  vi.stubEnv("EMAIL_PROVIDER", "resend"); vi.stubEnv("RESEND_API_KEY", "private-resend-key");
  const result = await getMarketingEmailReadiness("workspace"); expect(result).toMatchObject({ configured: true, transport: "RESEND", deliveryVerified: false });
  expect(JSON.stringify(result)).not.toContain("private-resend-key");
});
it("console or unknown providers and missing Resend keys are unavailable for actual campaigns", async () => {
  for (const provider of ["console", "unknown", "resend"]) {
    vi.stubEnv("EMAIL_PROVIDER", provider); expect(await getMarketingEmailReadiness("workspace")).toMatchObject({ configured: false, transport: null, reason: "TRANSPORT_NOT_CONFIGURED" });
  }
});
it("a settings lookup failure returns an unavailable state without leaking its raw error or falling back", async () => {
  m.platform.mockRejectedValue(new Error("private-smtp-user:private-password")); vi.stubEnv("EMAIL_PROVIDER", "resend"); vi.stubEnv("RESEND_API_KEY", "present");
  const result = await getMarketingEmailReadiness("workspace"); expect(result).toMatchObject({ configured: false, reason: "CONFIGURATION_UNAVAILABLE" });
  expect(JSON.stringify(result)).not.toContain("private-");
});
it("requires unsubscribe URL and signing prerequisites without generating or exposing a token", async () => {
  m.platform.mockResolvedValue({ host: "smtp.fixture", pass: "secret" });
  vi.stubEnv("API_URL", "http://public.example.test"); expect(await getMarketingEmailReadiness("workspace")).toMatchObject({ configured: false, reason: "UNSUBSCRIBE_NOT_CONFIGURED" });
  vi.stubEnv("API_URL", "https://api.example.test"); vi.stubEnv("EMAIL_UNSUBSCRIBE_SECRET", "short");
  const result = await getMarketingEmailReadiness("workspace"); expect(result).toMatchObject({ configured: false, reason: "UNSUBSCRIBE_NOT_CONFIGURED" }); expect(JSON.stringify(result)).not.toContain("token=");
});
