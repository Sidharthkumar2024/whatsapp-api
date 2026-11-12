import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ findUnique: vi.fn(), upsert: vi.fn(), update: vi.fn(), tenantFindUnique: vi.fn(), resolve: vi.fn(), sendMail: vi.fn(), createTransport: vi.fn() }));
vi.mock("@nexaflow/db", () => ({
  prisma: {
    partnerSmtpConfig: { findUnique: m.findUnique, upsert: m.upsert, update: m.update },
    tenant: { findUnique: m.tenantFindUnique },
  },
}));
vi.mock("../lib/tokenCrypto", () => ({ encryptToken: (s: string) => `enc:${s}`, decryptToken: (s: string) => s.replace(/^enc:/, "") }));
vi.mock("../lib/ssrfGuard", () => ({ resolvePublicWebhookDestination: m.resolve }));
vi.mock("nodemailer", () => ({ default: { createTransport: m.createTransport } }));

import { activePartnerSmtpFor, connectionChanged, savePartnerSmtp, smtpPartnerFor, testPartnerSmtp, trimError } from "./partnerSmtp.service";

const input = { host: "smtp.partner.test", port: 587, secure: false, username: "u", fromEmail: "hi@partner.test", fromName: "Partner", enabled: false };
const row = { partnerTenantId: "p1", ...input, passwordCipher: "enc:secret-pass", passwordLast4: "pass", verifiedAt: new Date("2026-11-01"), lastTestedAt: null, lastError: null, lastFailedAt: null };

beforeEach(() => {
  vi.clearAllMocks();
  m.upsert.mockImplementation(async ({ create, update }) => ({ ...row, ...(update ?? create) }));
  m.update.mockResolvedValue({});
  m.createTransport.mockReturnValue({ sendMail: m.sendMail });
  m.resolve.mockResolvedValue({ lookup: (_h: string, _o: unknown, cb: (e: Error | null, a: string) => void) => cb(null, "203.0.113.10") });
});

describe("rules", () => {
  it("needs a new test when anything about the connection changes", () => {
    expect(connectionChanged(row, input)).toBe(false);
    expect(connectionChanged(row, { ...input, fromName: "New name" })).toBe(false);
    expect(connectionChanged(row, { ...input, host: "smtp2.partner.test" })).toBe(true);
    expect(connectionChanged(row, { ...input, password: "new" })).toBe(true);
    expect(connectionChanged(null, input)).toBe(true);
  });

  it("never keeps the password in an error", () => {
    expect(trimError(new Error("bad login secret-pass for u"), "secret-pass")).toBe("bad login *** for u");
  });

  it("uses the partner's own server, or the parent partner's for a customer", async () => {
    m.tenantFindUnique.mockResolvedValueOnce({ id: "p1", type: "WHITE_LABEL", parentTenant: null });
    expect(await smtpPartnerFor("p1")).toBe("p1");
    m.tenantFindUnique.mockResolvedValueOnce({ id: "c1", type: "BUSINESS", parentTenant: { id: "p1", type: "WHITE_LABEL" } });
    expect(await smtpPartnerFor("c1")).toBe("p1");
    m.tenantFindUnique.mockResolvedValueOnce({ id: "d1", type: "DIRECT", parentTenant: null });
    expect(await smtpPartnerFor("d1")).toBeNull();
  });

  it("only sends through a server that is enabled and tested", async () => {
    m.tenantFindUnique.mockResolvedValue({ id: "p1", type: "WHITE_LABEL", parentTenant: null });
    m.findUnique.mockResolvedValueOnce({ ...row, enabled: false });
    expect(await activePartnerSmtpFor("p1")).toBeNull();
    m.findUnique.mockResolvedValueOnce({ ...row, enabled: true, verifiedAt: null });
    expect(await activePartnerSmtpFor("p1")).toBeNull();
    m.findUnique.mockResolvedValueOnce({ ...row, enabled: true });
    expect(await activePartnerSmtpFor("p1")).toMatchObject({ host: "smtp.partner.test", pass: "secret-pass" });
  });
});

describe("savePartnerSmtp", () => {
  it("rejects odd ports and turning on before a test", async () => {
    await expect(savePartnerSmtp("p1", { ...input, port: 6379, password: "x" }, "u1")).rejects.toMatchObject({ statusCode: 400 });
    m.findUnique.mockResolvedValue(null);
    await expect(savePartnerSmtp("p1", { ...input, enabled: true, password: "x" }, "u1")).rejects.toThrow(/test email/);
  });

  it("clears the test when the connection changes and keeps it otherwise", async () => {
    m.findUnique.mockResolvedValue(row);
    await savePartnerSmtp("p1", { ...input, host: "smtp2.partner.test" }, "u1");
    expect(m.upsert.mock.calls[0][0].update.verifiedAt).toBeNull();
    await savePartnerSmtp("p1", { ...input, fromName: "Renamed", enabled: true }, "u1");
    expect(m.upsert.mock.calls[1][0].update).toMatchObject({ verifiedAt: row.verifiedAt, enabled: true });
    expect(m.upsert.mock.calls[1][0].update.passwordCipher).toBeUndefined();
  });
});

describe("testPartnerSmtp", () => {
  it("connects to the vetted IP with TLS checked against the real host, and marks it tested", async () => {
    m.findUnique.mockResolvedValue({ ...row, verifiedAt: null });
    expect(await testPartnerSmtp("p1", "me@partner.test", new Date("2026-11-12T10:00:00Z"))).toEqual({ ok: true });
    expect(m.createTransport).toHaveBeenCalledWith(expect.objectContaining({ host: "203.0.113.10", requireTLS: true, tls: { servername: "smtp.partner.test" } }));
    expect(m.update).toHaveBeenLastCalledWith({ where: { partnerTenantId: "p1" }, data: expect.objectContaining({ lastError: null }) });
  });

  it("refuses private hosts and records the failure", async () => {
    m.findUnique.mockResolvedValue({ ...row, verifiedAt: null });
    m.resolve.mockRejectedValue(new Error("private"));
    const r = await testPartnerSmtp("p1", "me@partner.test");
    expect(r).toEqual({ ok: false, error: expect.stringMatching(/public mail server/) });
    expect(m.sendMail).not.toHaveBeenCalled();
  });

  it("limits how often a test can run", async () => {
    const now = new Date("2026-11-12T10:00:00Z");
    m.findUnique.mockResolvedValue({ ...row, lastTestedAt: new Date(now.getTime() - 5_000) });
    await expect(testPartnerSmtp("p1", "me@partner.test", now)).rejects.toMatchObject({ statusCode: 429 });
  });
});
