import { z } from "zod";

/** Email content is a typed document, never caller-supplied HTML. */
export function safeEmailUrl(value: string): boolean {
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    return url.protocol === "https:" && !url.username && !url.password &&
      !host.includes(":") && !/^\d+(?:\.\d+){3}$/.test(host) &&
      host !== "localhost" && host.includes(".") && !/\.(?:localhost|local|internal)$/.test(host);
  } catch { return false; }
}
const id = z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/);
const link = z.string().trim().min(1).max(2048).refine(safeEmailUrl, "Use a public HTTPS link without embedded credentials.");
export function emailMediaTenant(value: string): string | null {
  return /^\/api\/v1\/media\/file\/([A-Za-z0-9_-]{1,128})\/[a-f\d-]{36}\.(?:jpg|jpeg|png|webp)$/i.exec(value)?.[1] ?? null;
}
const imageLink = z.string().trim().min(1).max(2048).refine(value => safeEmailUrl(value) || emailMediaTenant(value) !== null, "Use a public HTTPS image or an uploaded workspace image.");
export function emailDesignBelongsToTenant(design: EmailDesign, tenantId: string): boolean {
  return design.blocks.every(block => block.type !== "IMAGE" || emailMediaTenant(block.url) === null || emailMediaTenant(block.url) === tenantId);
}
export const emailBlockSchema = z.discriminatedUnion("type", [
  z.object({ id, type: z.literal("HEADING"), text: z.string().trim().min(1).max(300) }).strict(),
  z.object({ id, type: z.literal("TEXT"), text: z.string().trim().min(1).max(10000) }).strict(),
  z.object({ id, type: z.literal("IMAGE"), url: imageLink, alt: z.string().trim().min(1).max(300) }).strict(),
  z.object({ id, type: z.literal("BUTTON"), text: z.string().trim().min(1).max(120), url: link }).strict(),
  z.object({ id, type: z.literal("DIVIDER") }).strict(),
]);
export const emailDesignSchema = z.object({ version: z.literal(1), blocks: z.array(emailBlockSchema).min(1).max(40) }).strict().superRefine((design, context) => {
  if (new Set(design.blocks.map(block => block.id)).size !== design.blocks.length) context.addIssue({ code: "custom", message: "Each email block needs a unique identity." });
  if (!design.blocks.some(block => block.type !== "DIVIDER")) context.addIssue({ code: "custom", message: "Add some email content before saving." });
  if (emailDesignText(design).length > 20000) context.addIssue({ code: "custom", message: "Keep the complete message within 20,000 characters." });
});
export type EmailDesign = z.infer<typeof emailDesignSchema>;
export type EmailBlock = z.infer<typeof emailBlockSchema>;
export interface EmailMergeValues { first_name: string; email: string }
export function mergeEmailText(value: string, values?: EmailMergeValues): string {
  return values ? value.replace(/\{\{\s*(first_name|email)\s*\}\}/g, (_match, key: keyof EmailMergeValues) => values[key]) : value;
}
export function escapeEmailHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
export function emailDesignText(design: { blocks: EmailBlock[] }, values?: EmailMergeValues): string {
  return design.blocks.map(block => block.type === "DIVIDER" ? "---" : block.type === "IMAGE" ? `${mergeEmailText(block.alt, values)}\n${block.url}` : block.type === "BUTTON" ? `${mergeEmailText(block.text, values)}\n${block.url}` : mergeEmailText(block.text, values)).join("\n\n");
}
export function renderEmailDesign(input: EmailDesign, values?: EmailMergeValues, options: { mediaBaseUrl?: string; preview?: boolean } = {}): { html: string; text: string } {
  const design = emailDesignSchema.parse(input);
  const imageUrl = (value: string) => {
    if (!emailMediaTenant(value)) return value;
    let base: URL;
    try { base = new URL(options.mediaBaseUrl ?? ""); } catch { throw new Error("Configure a public HTTPS API URL before sending locally stored email images."); }
    if (base.username || base.password || base.protocol !== "https:" && !(options.preview && base.protocol === "http:" && ["localhost", "127.0.0.1"].includes(base.hostname))) throw new Error("Configure a public HTTPS API URL before sending locally stored email images.");
    return new URL(value, base.origin).href;
  };
  const text = (value: string) => escapeEmailHtml(mergeEmailText(value, values)).replace(/\r?\n/g, "<br>");
  const rows = design.blocks.map(block => {
    let content: string;
    switch (block.type) {
      case "HEADING": content = `<h1 style="margin:0;font-size:28px;line-height:1.3;color:#111827">${text(block.text)}</h1>`; break;
      case "TEXT": content = `<p style="margin:0;font-size:16px;line-height:1.6;color:#374151">${text(block.text)}</p>`; break;
      case "IMAGE": content = `<img src="${escapeEmailHtml(imageUrl(block.url))}" alt="${escapeEmailHtml(mergeEmailText(block.alt, values))}" style="display:block;border:0;max-width:100%;width:100%;height:auto">`; break;
      case "BUTTON": content = `<a href="${escapeEmailHtml(block.url)}" rel="noopener noreferrer" style="display:inline-block;background:#059669;color:#ffffff;font-weight:bold;text-decoration:none;border-radius:8px;padding:12px 20px">${text(block.text)}</a>`; break;
      case "DIVIDER": content = `<hr style="border:0;border-top:1px solid #d1d5db;margin:4px 0">`; break;
    }
    return `<tr><td style="padding:12px 24px;overflow-wrap:anywhere">${content}</td></tr>`;
  }).join("");
  const plain = emailDesignText({ blocks: design.blocks.map(block => block.type === "IMAGE" ? { ...block, url: imageUrl(block.url) } : block) }, values);
  return { html: `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;background:#f3f4f6"><table role="presentation" style="width:100%;border-collapse:collapse"><tr><td style="padding:20px 8px"><table role="presentation" style="width:100%;max-width:600px;margin:auto;border-collapse:collapse;background:#ffffff">${rows}</table></td></tr></table></body></html>`, text: plain };
}
export function emailPreviewDocument(html: string, mediaBaseUrl?: string): string {
  let local = "";
  try { const base = new URL(mediaBaseUrl ?? ""); if (base.protocol === "http:" && ["localhost", "127.0.0.1"].includes(base.hostname)) local = ` ${base.origin}`; } catch { /* No local preview origin configured. */ }
  return html.replace("<head>", `<head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https:${local}; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'">`);
}
