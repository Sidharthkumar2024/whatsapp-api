import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  brandingFindUnique: vi.fn(),
  brandingCreate: vi.fn(),
  brandingUpsert: vi.fn(),
  brandingUpdate: vi.fn(),
  brandingDelete: vi.fn(),
  tenantFindUnique: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    branding: {
      findUnique: mocks.brandingFindUnique,
      create: mocks.brandingCreate,
      update: mocks.brandingUpdate,
      upsert: mocks.brandingUpsert,
      delete: mocks.brandingDelete,
    },
    tenant: { findUnique: mocks.tenantFindUnique },
  },
}));

import { generateBrandingCss, getBranding, updateBranding } from "./whitelabel.service";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("generateBrandingCss", () => {
  const base = {
    primaryColor: "#112233",
    secondaryColor: "#445566",
    accentColor: "#778899",
    fontFamily: "Inter",
    fontUrl: null,
    customCss: null,
  };

  it("injects the brand color + font variables", () => {
    const css = generateBrandingCss(base);
    expect(css).toContain("--color-primary: #112233");
    expect(css).toContain("--color-secondary: #445566");
    expect(css).toContain("--color-accent: #778899");
    expect(css).toContain('"Inter"');
  });

  it("omits font-url when none is set but includes it when present", () => {
    expect(generateBrandingCss(base)).not.toContain("--font-url");
    const withFont = generateBrandingCss({ ...base, fontUrl: "https://f.example/x.woff2" });
    expect(withFont).toContain("--font-url: url('https://f.example/x.woff2')");
  });

  it("appends custom CSS verbatim", () => {
    const css = generateBrandingCss({ ...base, customCss: ".btn{color:red}" });
    expect(css).toContain(".btn{color:red}");
  });
});

describe("getBranding", () => {
  it("returns existing branding without creating", async () => {
    mocks.brandingFindUnique.mockResolvedValue({ tenantId: "t1", primaryColor: "#000000" });
    const b = await getBranding("t1");
    expect(b.primaryColor).toBe("#000000");
    expect(mocks.brandingCreate).not.toHaveBeenCalled();
  });

  it("creates default branding when none exists", async () => {
    mocks.brandingFindUnique.mockResolvedValue(null);
    mocks.brandingUpsert.mockResolvedValue({ tenantId: "t1", primaryColor: "#0066cc" });
    const b = await getBranding("t1");
    expect(mocks.brandingUpsert).toHaveBeenCalledOnce();
    expect(b.primaryColor).toBe("#0066cc");
  });
});

describe("updateBranding validation", () => {
  it("rejects when the tenant does not exist", async () => {
    mocks.tenantFindUnique.mockResolvedValue(null);
    await expect(updateBranding("missing", { primaryColor: "#123456" })).rejects.toThrow(
      "Tenant not found",
    );
  });

  it("rejects an invalid hex color", async () => {
    mocks.tenantFindUnique.mockResolvedValue({ id: "t1" });
    await expect(updateBranding("t1", { primaryColor: "blue" })).rejects.toThrow(
      "Invalid primaryColor",
    );
  });

  it("rejects an invalid logo URL", async () => {
    mocks.tenantFindUnique.mockResolvedValue({ id: "t1" });
    await expect(updateBranding("t1", { logoUrl: "not a url" })).rejects.toThrow("Invalid logoUrl");
  });

  it.each(["javascript:alert(1)", "data:text/html,x"])("rejects %s as a picture", async (logoUrl) => {
    mocks.tenantFindUnique.mockResolvedValue({ id: "t1" });
    await expect(updateBranding("t1", { logoUrl })).rejects.toThrow("Invalid logoUrl");
  });

  it("clears a picture with null and keeps the ones left out", async () => {
    mocks.tenantFindUnique.mockResolvedValue({ id: "t1" });
    mocks.brandingFindUnique.mockResolvedValue({ tenantId: "t1" });
    mocks.brandingUpdate.mockResolvedValue({ tenantId: "t1" });
    await updateBranding("t1", { logoUrl: null });
    const { data } = mocks.brandingUpdate.mock.calls.at(-1)![0];
    expect(data.logoUrl).toBeNull();
    expect(data.faviconUrl).toBeUndefined();
  });

  it("keeps older saved values from breaking out of the brand CSS", () => {
    const css = generateBrandingCss({
      primaryColor: "red;} body{display:none", secondaryColor: "#ffffff", accentColor: "#000000",
      fontFamily: 'Inter"; } body { display: none', fontUrl: "https://fonts.example/a.woff2?x=');}body{display:none}",
    });
    expect(css).toContain("--color-primary: #0066cc;");
    expect(css).toContain("a.woff2?x=%27%29;}body{display:none}')");
    expect(css).not.toMatch(/"Inter"; \}/);
    expect(generateBrandingCss({ fontFamily: "Inter", fontUrl: null })).not.toContain("@font-face");
  });

  it("updates when inputs are valid", async () => {
    mocks.tenantFindUnique.mockResolvedValue({ id: "t1" });
    mocks.brandingFindUnique.mockResolvedValue({ tenantId: "t1" });
    mocks.brandingUpdate.mockResolvedValue({ tenantId: "t1", primaryColor: "#abcdef" });
    const res = await updateBranding("t1", { primaryColor: "#abcdef" });
    expect(res.primaryColor).toBe("#abcdef");
    expect(mocks.brandingUpdate).toHaveBeenCalledOnce();
  });
});
