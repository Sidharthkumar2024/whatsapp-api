import { describe, expect, it } from "vitest";
import {
  normalizeSmtpInput,
  renderOtpEmail,
  toSafeSmtpConfig,
} from "./smtpConfig.service";

describe("normalizeSmtpInput", () => {
  it("trims + defaults port and fromName", () => {
    const n = normalizeSmtpInput({
      host: "  smtp.test  ",
      username: " u ",
      fromEmail: " a@b.c ",
    });
    expect(n.host).toBe("smtp.test");
    expect(n.username).toBe("u");
    expect(n.fromEmail).toBe("a@b.c");
    expect(n.port).toBe(587);
    expect(n.fromName).toBe("Nexadly");
    expect(n.secure).toBe(false);
    expect(n.enabled).toBe(false);
  });

  it("keeps a valid port + flags", () => {
    const n = normalizeSmtpInput({
      port: 465,
      secure: true,
      enabled: true,
      fromName: "Acme",
    });
    expect(n.port).toBe(465);
    expect(n.secure).toBe(true);
    expect(n.enabled).toBe(true);
    expect(n.fromName).toBe("Acme");
  });

  it("falls back to 587 for an invalid port", () => {
    expect(normalizeSmtpInput({ port: 0 }).port).toBe(587);
    expect(normalizeSmtpInput({ port: -5 }).port).toBe(587);
  });
});

describe("toSafeSmtpConfig", () => {
  it("masks the password (cipher never returned raw)", () => {
    const safe = toSafeSmtpConfig({
      host: "smtp.test",
      port: 465,
      secure: true,
      username: "u",
      fromEmail: "a@b.c",
      fromName: "Acme",
      enabled: true,
      passwordCipher: "cipher-blob",
      passwordLast4: "1234",
    });
    expect(safe.hasPassword).toBe(true);
    expect(safe.passwordLast4).toBe("1234");
    expect(JSON.stringify(safe)).not.toContain("cipher-blob");
  });

  it("reports hasPassword=false when no cipher", () => {
    const safe = toSafeSmtpConfig({
      host: "",
      port: 587,
      secure: false,
      username: "",
      fromEmail: "",
      fromName: "Nexadly",
      enabled: false,
      passwordCipher: null,
      passwordLast4: null,
    });
    expect(safe.hasPassword).toBe(false);
    expect(safe.passwordLast4).toBeNull();
  });
});

describe("renderOtpEmail", () => {
  it("substitutes code/minutes/appName and wraps plain text as html", () => {
    const r = renderOtpEmail(
      { subject: "{{appName}} code", body: "Code {{code}}, expires {{minutes}}m." },
      { code: "123456", minutes: 5, appName: "Acme" },
    );
    expect(r.subject).toBe("Acme code");
    expect(r.text).toBe("Code 123456, expires 5m.");
    expect(r.html).toBe("<p>Code 123456, expires 5m.</p>");
  });

  it("defaults minutes=10 and appName=Nexadly", () => {
    const r = renderOtpEmail(
      { subject: "x", body: "{{code}} {{minutes}} {{appName}}" },
      { code: "999" },
    );
    expect(r.text).toBe("999 10 Nexadly");
  });

  it("passes an html template body through untouched", () => {
    const r = renderOtpEmail({ subject: "s", body: "<b>{{code}}</b>" }, { code: "42" });
    expect(r.html).toBe("<b>42</b>");
  });

  it("upgrades the legacy default in place and keeps the actual OTP and expiry", () => {
    const r = renderOtpEmail(
      {
        subject: "Your NexaFlow verification code",
        body: "Your verification code is {{code}}. It expires in {{minutes}} minutes. If you did not request this, ignore this email.",
      },
      { code: "012345", minutes: 5 },
    );
    expect(r.subject).toBe("Your Nexadly verification code");
    expect(r.subject).not.toContain("012345");
    expect(r.text).toContain("012345");
    expect(r.html).toContain("012345");
    expect(r.text).toContain("5 minutes");
    expect(r.html).toContain("5 minutes");
    expect(r.html).toContain("Nexadly security check");
  });

  it("moves a saved copy of the previous default to the current brand", () => {
    const r = renderOtpEmail({
      subject: "Your Nexa Flow verification code",
      body: "Your Nexa Flow verification code is {{code}}.\n\nThis code expires in {{minutes}} minutes. Keep this code private. If you didn't request it, you can ignore this email.",
    }, { code: "012345", minutes: 5 });
    expect(`${r.subject} ${r.text} ${r.html}`).not.toMatch(/Nexa ?Flow/);
    expect(r.text).toContain("012345");
  });

  it("escapes placeholder values inside custom HTML without replacing its structure", () => {
    const r = renderOtpEmail(
      { subject: "Welcome to {{appName}}", body: "<b>{{appName}}</b> code: {{code}}" },
      { code: "42", appName: "A & B <Salon>" },
    );
    expect(r.subject).toBe("Welcome to A & B <Salon>");
    expect(r.html).toBe("<b>A &amp; B &lt;Salon&gt;</b> code: 42");
  });
});
