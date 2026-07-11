import { describe, expect, it } from "vitest";
import { normalizeStorageConfigInput, rowToUsableConfig } from "./objectStorageConfig.service";

const decrypt = (c: string) => (c.startsWith("enc(") ? c.slice(4, -1) : c);

function row(overrides: Partial<Parameters<typeof rowToUsableConfig>[0]> = {}) {
  return {
    bucket: "media",
    region: "ap-south-1",
    endpoint: null,
    publicBaseUrl: "https://cdn.example.com",
    forcePathStyle: false,
    accessKeyId: "AKIA123",
    secretAccessKeyCipher: "enc(secret123)",
    secretAccessKeyLast4: "t123",
    enabled: true,
    ...overrides,
  };
}

describe("normalizeStorageConfigInput", () => {
  it("trims, strips trailing slashes, and coerces flags", () => {
    const n = normalizeStorageConfigInput({
      bucket: "  media  ",
      publicBaseUrl: "https://cdn.example.com/",
      endpoint: "  ",
      enabled: true,
      forcePathStyle: true,
    });
    expect(n.bucket).toBe("media");
    expect(n.publicBaseUrl).toBe("https://cdn.example.com");
    expect(n.endpoint).toBeNull();
    expect(n.enabled).toBe(true);
    expect(n.forcePathStyle).toBe(true);
  });
});

describe("rowToUsableConfig", () => {
  it("maps a complete enabled row into an uploadable config with credentials", () => {
    const cfg = rowToUsableConfig(row(), decrypt);
    expect(cfg).not.toBeNull();
    expect(cfg!.bucket).toBe("media");
    expect(cfg!.publicBaseUrl).toBe("https://cdn.example.com");
    expect(cfg!.credentials).toEqual({ accessKeyId: "AKIA123", secretAccessKey: "secret123" });
  });

  it("defaults region to 'auto' when an endpoint (R2) is set and region blank", () => {
    const cfg = rowToUsableConfig(
      row({ region: "", endpoint: "https://acct.r2.cloudflarestorage.com" }),
      decrypt,
    );
    expect(cfg!.region).toBe("auto");
    expect(cfg!.endpoint).toBe("https://acct.r2.cloudflarestorage.com");
  });

  it("returns null when disabled", () => {
    expect(rowToUsableConfig(row({ enabled: false }), decrypt)).toBeNull();
  });

  it("returns null when required fields are missing", () => {
    expect(rowToUsableConfig(row({ bucket: "" }), decrypt)).toBeNull();
    expect(rowToUsableConfig(row({ accessKeyId: "" }), decrypt)).toBeNull();
    expect(rowToUsableConfig(row({ secretAccessKeyCipher: null }), decrypt)).toBeNull();
  });

  it("rejects a non-HTTPS or credential-bearing public URL (Google must fetch it)", () => {
    expect(rowToUsableConfig(row({ publicBaseUrl: "http://cdn.example.com" }), decrypt)).toBeNull();
    expect(rowToUsableConfig(row({ publicBaseUrl: "https://u:p@cdn.example.com" }), decrypt)).toBeNull();
    expect(rowToUsableConfig(row({ publicBaseUrl: "https://cdn.example.com?x=1" }), decrypt)).toBeNull();
    expect(rowToUsableConfig(row({ publicBaseUrl: "not-a-url" }), decrypt)).toBeNull();
  });

  it("returns null when the secret fails to decrypt", () => {
    const cfg = rowToUsableConfig(row(), () => {
      throw new Error("bad key");
    });
    expect(cfg).toBeNull();
  });
});
