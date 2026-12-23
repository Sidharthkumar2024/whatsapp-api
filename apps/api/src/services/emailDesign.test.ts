import { describe, expect, it } from "vitest";
import { emailDesignSchema, emailDesignText, emailPreviewDocument, renderEmailDesign, safeEmailUrl, emailDesignBelongsToTenant, type EmailDesign } from "@nexaflow/shared";

const design: EmailDesign = { version: 1, blocks: [
  { id: "title", type: "HEADING", text: "Hello {{first_name}} <script>" },
  { id: "body", type: "TEXT", text: "Email: {{email}}\nOffer & details" },
  { id: "image", type: "IMAGE", url: "https://images.example.test/product.png?x=1&y=2", alt: 'Product "image"' },
  { id: "cta", type: "BUTTON", url: "https://store.example.test/offer", text: "View offer" },
  { id: "divider", type: "DIVIDER" },
] };
describe("Typed email content", () => {
  it("keeps owned LOCAL paths saveable, expands only a trusted origin and requires public HTTPS for actual send", () => {
    const local: EmailDesign = { version: 1, blocks: [{ id: "image", type: "IMAGE", url: "/api/v1/media/file/workspace/12345678-1234-1234-1234-123456789abc.png", alt: "Owned" }] };
    expect(emailDesignSchema.safeParse(local).success).toBe(true); expect(emailDesignBelongsToTenant(local, "workspace")).toBe(true); expect(emailDesignBelongsToTenant(local, "foreign")).toBe(false);
    expect(renderEmailDesign(local, undefined, { mediaBaseUrl: "http://127.0.0.1:4000", preview: true }).html).toContain("http://127.0.0.1:4000/api/v1/media/file/workspace/");
    expect(() => renderEmailDesign(local, undefined, { mediaBaseUrl: "http://127.0.0.1:4000" })).toThrow(/public HTTPS/i);
    expect(renderEmailDesign(local, undefined, { mediaBaseUrl: "https://api.example.test" }).text).toContain("https://api.example.test/api/v1/media/file/workspace/");
    expect(emailDesignSchema.safeParse({ version: 1, blocks: [{ ...local.blocks[0], url: "/api/v1/media/file/workspace/../../private" }] }).success).toBe(false);
  });
  it("renders every module in order and escapes merged text and attributes", () => {
    const rendered = renderEmailDesign(design, { first_name: "<Asha>", email: "asha@example.test" });
    expect(rendered.html).toContain("Hello &lt;Asha&gt; &lt;script&gt;");
    expect(rendered.html).not.toContain("<script>");
    expect(rendered.html).toContain("&quot;image&quot;");
    expect(rendered.html).toContain("x=1&amp;y=2");
    expect(rendered.html.indexOf("<h1")).toBeLessThan(rendered.html.indexOf("<img"));
    expect(rendered.text).toContain("Email: asha@example.test\nOffer & details");
    expect(emailDesignText(design)).toContain("https://store.example.test/offer");
    expect(emailPreviewDocument(rendered.html)).toContain("default-src 'none'");
  });
  it.each(["javascript:alert(1)", "data:image/svg+xml,x", "http://store.example.test/a", "https://user:secret@store.example.test", "https://127.0.0.1/a", "https://localhost/a", "https://api.internal/a"])("rejects unsafe image or CTA URL %s", url => {
    expect(safeEmailUrl(url)).toBe(false);
    expect(emailDesignSchema.safeParse({ version: 1, blocks: [{ id: "image", type: "IMAGE", url, alt: "Product" }] }).success).toBe(false);
  });
  it("rejects arbitrary HTML, duplicate IDs, empty-only dividers and oversized content", () => {
    expect(emailDesignSchema.safeParse({ ...design, html: "<script>" }).success).toBe(false);
    expect(emailDesignSchema.safeParse({ version: 1, blocks: [design.blocks[0], design.blocks[0]] }).success).toBe(false);
    expect(emailDesignSchema.safeParse({ version: 1, blocks: [{ id: "line", type: "DIVIDER" }] }).success).toBe(false);
    expect(emailDesignSchema.safeParse({ version: 1, blocks: Array.from({ length: 3 }, (_, index) => ({ id: String(index), type: "TEXT", text: "x".repeat(10000) })) }).success).toBe(false);
  });
});
