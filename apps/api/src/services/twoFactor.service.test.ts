import { describe, expect, it, vi } from "vitest";
import {
  base32Decode,
  base32Encode,
  buildOtpauthUrl,
  evaluateEmailOtp,
  gateTwoFactor,
  generateNumericOtp,
  generateRecoveryCodes,
  generateSecret,
  hashOtp,
  hashRecoveryCode,
  issueAndSendEmailOtp,
  normalizeRecoveryCode,
  totp,
  verifyTotp,
  verifyUserToken,
} from "./twoFactor.service";

const mocks = vi.hoisted(() => ({ findUnique: vi.fn(), updateMany: vi.fn(), sendEmail: vi.fn() }));
vi.mock("@nexaflow/db", () => ({ prisma: { user: { findUnique: mocks.findUnique, updateMany: mocks.updateMany } } }));
vi.mock("./email.service", () => ({ sendEmail: mocks.sendEmail }));
vi.mock("./smtpConfig.service", () => ({
  getSafeSmtpConfig: async () => ({}),
  renderOtpEmail: () => ({ subject: "OTP", text: "OTP", html: "OTP" }),
}));

describe("sign-in factor safety", () => {
  it("fails closed for an enabled TOTP account with no secret", async () => {
    mocks.findUnique.mockResolvedValueOnce({ twoFactorEnabled: true, twoFactorMethod: "TOTP", twoFactorSecret: null });
    await expect(verifyUserToken("user", "123456")).resolves.toBe(false);
  });

  it("requires the expected enrollment for a pending challenge", async () => {
    mocks.findUnique.mockResolvedValueOnce({ twoFactorEnabled: false });
    await expect(verifyUserToken("user", "123456", "TOTP")).resolves.toBe(false);
    mocks.findUnique.mockResolvedValueOnce({ twoFactorEnabled: true, twoFactorMethod: "EMAIL" });
    await expect(verifyUserToken("user", "123456", "TOTP")).resolves.toBe(false);
    mocks.findUnique.mockResolvedValueOnce({ twoFactorEnabled: false });
    await expect(verifyUserToken("user", "123456")).resolves.toBe(true);
  });

  it("only dispatches a code after atomically claiming the cooldown", async () => {
    mocks.sendEmail.mockClear();
    mocks.findUnique.mockResolvedValueOnce({ email: "user@example.test" });
    mocks.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(issueAndSendEmailOtp("user")).resolves.toBe(false);
    expect(mocks.sendEmail).not.toHaveBeenCalled();

    mocks.findUnique.mockResolvedValueOnce({ email: "user@example.test" });
    mocks.updateMany.mockResolvedValueOnce({ count: 1 });
    await expect(issueAndSendEmailOtp("user")).resolves.toBe(true);
    expect(mocks.updateMany).toHaveBeenLastCalledWith(expect.objectContaining({
      where: { id: "user", OR: [{ emailOtpExpiresAt: null }, { emailOtpExpiresAt: { lte: expect.any(Date) } }] },
    }));
    expect(mocks.sendEmail).toHaveBeenCalledTimes(1);
  });

  it("releases only the matching cooldown claim after delivery fails", async () => {
    mocks.updateMany.mockClear();
    mocks.findUnique.mockResolvedValueOnce({ email: "user@example.test" });
    mocks.updateMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 1 });
    const deliveryError = new Error("Transport unavailable");
    mocks.sendEmail.mockRejectedValueOnce(deliveryError);

    await expect(issueAndSendEmailOtp("user")).rejects.toBe(deliveryError);

    const { emailOtpCodeHash, emailOtpExpiresAt } = mocks.updateMany.mock.calls[0][0].data;
    expect(mocks.updateMany).toHaveBeenLastCalledWith({
      where: { id: "user", emailOtpCodeHash, emailOtpExpiresAt },
      data: { emailOtpCodeHash: null, emailOtpExpiresAt: null, emailOtpAttempts: 0 },
    });
  });
});

// RFC 6238 reference secret: ASCII "12345678901234567890" (20 bytes).
const RFC_SECRET_B32 = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";

describe("base32", () => {
  it("decodes the RFC secret to the ASCII bytes", () => {
    expect(base32Decode(RFC_SECRET_B32).toString("utf8")).toBe(
      "12345678901234567890",
    );
  });
  it("round-trips arbitrary bytes", () => {
    const buf = Buffer.from("the quick brown fox");
    expect(base32Decode(base32Encode(buf)).equals(buf)).toBe(true);
  });
  it("is case-insensitive and ignores padding/spaces", () => {
    const a = base32Decode(RFC_SECRET_B32);
    const b = base32Decode(RFC_SECRET_B32.toLowerCase() + "===");
    expect(a.equals(b)).toBe(true);
  });
});

describe("totp (RFC 6238 SHA1 vectors, 6-digit)", () => {
  // 8-digit RFC codes truncated to the trailing 6 digits.
  const cases: Array<[number, string]> = [
    [59, "287082"],
    [1111111109, "081804"],
    [1111111111, "050471"],
    [1234567890, "005924"],
    [2000000000, "279037"],
  ];
  for (const [time, code] of cases) {
    it(`T=${time} → ${code}`, () => {
      expect(totp(RFC_SECRET_B32, time)).toBe(code);
    });
  }
});

describe("verifyTotp", () => {
  it("accepts the current code", () => {
    expect(verifyTotp(RFC_SECRET_B32, "287082", 59, 1)).toBe(true);
  });
  it("tolerates one step of drift", () => {
    // 30s later still within ±1 window.
    expect(verifyTotp(RFC_SECRET_B32, "287082", 89, 1)).toBe(true);
  });
  it("rejects beyond the window", () => {
    expect(verifyTotp(RFC_SECRET_B32, "287082", 119, 1)).toBe(false);
  });
  it("rejects malformed tokens", () => {
    expect(verifyTotp(RFC_SECRET_B32, "12345", 59)).toBe(false);
    expect(verifyTotp(RFC_SECRET_B32, "abcdef", 59)).toBe(false);
    expect(verifyTotp(RFC_SECRET_B32, "", 59)).toBe(false);
  });
  it("rejects a wrong-but-valid-shape code", () => {
    expect(verifyTotp(RFC_SECRET_B32, "000000", 59, 1)).toBe(false);
  });
});

describe("gateTwoFactor (login decision)", () => {
  it("passes through when 2FA is disabled", () => {
    expect(gateTwoFactor(false, undefined, false)).toBe("not_required");
    expect(gateTwoFactor(false, "123456", false)).toBe("not_required");
  });
  it("requires a code when enabled and none supplied", () => {
    expect(gateTwoFactor(true, undefined, false)).toBe("code_required");
    expect(gateTwoFactor(true, "   ", false)).toBe("code_required");
  });
  it("rejects an invalid code", () => {
    expect(gateTwoFactor(true, "000000", false)).toBe("invalid_code");
  });
  it("accepts a valid code", () => {
    expect(gateTwoFactor(true, "287082", true)).toBe("ok");
  });
});

describe("generateSecret + otpauth", () => {
  it("produces a decodable base32 secret of ~32 chars (20 bytes)", () => {
    const s = generateSecret();
    expect(s).toMatch(/^[A-Z2-7]+$/);
    expect(base32Decode(s).length).toBe(20);
  });
  it("builds a scannable otpauth URL", () => {
    const url = buildOtpauthUrl("ABC234", "user@acme.com", "NexaFlow");
    expect(url.startsWith("otpauth://totp/NexaFlow:user%40acme.com?")).toBe(true);
    expect(url).toContain("secret=ABC234");
    expect(url).toContain("issuer=NexaFlow");
    expect(url).toContain("digits=6");
    expect(url).toContain("period=30");
  });
});

describe("email OTP", () => {
  it("generateNumericOtp returns the requested number of digits", () => {
    expect(generateNumericOtp()).toMatch(/^\d{6}$/);
    expect(generateNumericOtp(8)).toMatch(/^\d{8}$/);
  });

  it("hashOtp is deterministic, trims, and is sha256 hex", () => {
    expect(hashOtp("123456")).toMatch(/^[0-9a-f]{64}$/);
    expect(hashOtp("123456 ")).toBe(hashOtp("123456"));
    expect(hashOtp("123456")).not.toBe(hashOtp("654321"));
  });

  describe("evaluateEmailOtp", () => {
    const now = 1_700_000_000_000;
    const hash = hashOtp("123456");
    const live = { hash, expiresAt: new Date(now + 60_000), attempts: 0 };

    it("accepts the matching code", () => {
      expect(evaluateEmailOtp(live, "123456", now)).toBe("ok");
    });
    it("rejects a wrong or malformed code", () => {
      expect(evaluateEmailOtp(live, "654321", now)).toBe("invalid");
      expect(evaluateEmailOtp(live, "12ab", now)).toBe("invalid");
    });
    it("returns 'none' with no stored code", () => {
      expect(evaluateEmailOtp({ hash: null, expiresAt: null, attempts: 0 }, "123456", now)).toBe("none");
    });
    it("returns 'expired' past the TTL", () => {
      expect(evaluateEmailOtp({ ...live, expiresAt: new Date(now - 1) }, "123456", now)).toBe("expired");
    });
    it("returns 'locked' once attempts hit the cap (even for a correct code)", () => {
      expect(evaluateEmailOtp({ ...live, attempts: 5 }, "123456", now)).toBe("locked");
    });
  });
});

describe("recovery codes", () => {
  it("generates the requested count, all unique and well-formed", () => {
    const codes = generateRecoveryCodes();
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    for (const c of codes) expect(c).toMatch(/^[0-9a-f]{5}-[0-9a-f]{5}$/);
    expect(generateRecoveryCodes(3)).toHaveLength(3);
  });

  it("normalizes formatting (case, dashes, spaces)", () => {
    expect(normalizeRecoveryCode("AB12c-DE34f")).toBe("ab12cde34f");
    expect(normalizeRecoveryCode("  a1 b2 ")).toBe("a1b2");
  });

  it("hashes deterministically and ignores formatting", () => {
    expect(hashRecoveryCode("ab12c-de34f")).toMatch(/^[0-9a-f]{64}$/);
    expect(hashRecoveryCode("ab12c-de34f")).toBe(hashRecoveryCode("AB12C DE34F"));
    expect(hashRecoveryCode("ab12c-de34f")).not.toBe(hashRecoveryCode("00000-00000"));
  });
});
