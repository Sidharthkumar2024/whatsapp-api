export function shopifyDomain(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const domain = input.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/+$/, "");
  return /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.myshopify\.com$/.test(domain)
    ? domain
    : null;
}
import { createHmac, timingSafeEqual } from "node:crypto";


export function shopifyBindingProof(secret: string, tenantId: string, domain: string, token: string): string {
  return createHmac("sha256", secret)
    .update(JSON.stringify(["nexaflow-shopify-binding", tenantId, domain, token]))
    .digest("hex");
}

export function verifiedShopifyDomain(secret: string, tenantId: string, credential: string): string | null {
  try {
    const binding = JSON.parse(credential);
    const domain = shopifyDomain(binding?.shopDomain);
    if (!domain || typeof binding.accessToken !== "string" || !binding.accessToken ||
        typeof binding.shopifyProof !== "string" || !/^[a-f0-9]{64}$/.test(binding.shopifyProof)) return null;
    const expected = shopifyBindingProof(secret, tenantId, domain, binding.accessToken);
    return timingSafeEqual(Buffer.from(binding.shopifyProof, "hex"), Buffer.from(expected, "hex")) ? domain : null;
  } catch {
    return null;
  }
}
