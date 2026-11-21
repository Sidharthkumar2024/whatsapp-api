import { describe, expect, it } from "vitest";
import { encryptToken } from "../lib/tokenCrypto";
import { merchantGatewayInput, merchantGatewayPublic } from "./partnerMerchantGateway.service";

const swift = { gateway: "SWIFTUPI", enabled: false, mode: "test", apiSecret: "sk_test_example-only-key", webhookSecret: "example-webhook-secret", baseUrl: "https://payments.example.com", issuerName: "Example merchant", taxBps: 0 };
describe("partner merchant credentials", () => {
  it("does not expose a stored secret or webhook secret", () => {
    const result = merchantGatewayPublic({ id: "credential", ciphertext: encryptToken(JSON.stringify(swift)), status: "ACTIVE", updatedAt: new Date() });
    expect(result.keyHint).toBe("••••-key");
    expect(JSON.stringify(result)).not.toContain(swift.apiSecret);
    expect(JSON.stringify(result)).not.toContain(swift.webhookSecret);
    expect(result.enabled).toBe(false);
  });
  it("overrides a gateway's tax without replacing its callback credential", () => {
    const row = { id: "credential", ciphertext: encryptToken(JSON.stringify({ ...swift, taxBps: 1800 })), status: "ACTIVE", updatedAt: new Date() };
    expect(merchantGatewayPublic(row).taxBps).toBe(1800);
    const result = merchantGatewayPublic({ ...row, metadata: JSON.stringify({ checkoutTaxBps: 0 }) });
    expect(result).toMatchObject({ id: "credential", taxBps: 0 });
    expect(JSON.stringify(result)).not.toContain(swift.webhookSecret);
  });
  it("refuses mode/key mismatch and unknown providers", () => {
    expect(merchantGatewayInput.safeParse({ ...swift, mode: "live" }).success).toBe(false);
    expect(merchantGatewayInput.safeParse({ ...swift, gateway: "UNKNOWN" }).success).toBe(false);
  });
  it.each(["http://payments.example.com", "https://user:secret@payments.example.com", "https://payments.example.com/api", "https://payments.example.com?key=x"])("refuses unsafe SwiftUPI origins: %s", baseUrl => {
    expect(merchantGatewayInput.safeParse({ ...swift, baseUrl }).success).toBe(false);
  });
  it("requires an explicit bounded tax decision, including zero", () => {
    expect(merchantGatewayInput.safeParse(swift).success).toBe(true);
    expect(merchantGatewayInput.safeParse({ ...swift, taxBps: undefined }).success).toBe(false);
    expect(merchantGatewayInput.safeParse({ ...swift, taxBps: 10001 }).success).toBe(false);
  });
});
