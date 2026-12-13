import type { Metadata } from "next";
import { NEXADLY_ORIGINS, platformOriginsFor } from "@nexaflow/shared";
import { PUBLIC_BRAND } from "./brand";

function httpsOrigin(value: string | undefined): string | null {
  if (!value) return null;
  try { const url = new URL(value); return url.protocol === "https:" && !url.username && !url.password ? url.origin : null; }
  catch { return null; }
}

export function publicSiteOrigin(): string {
  const explicit = httpsOrigin(process.env.NEXT_PUBLIC_SITE_URL);
  if (explicit) return explicit;
  const apiOrigin = httpsOrigin(process.env.NEXT_PUBLIC_API_URL);
  return (apiOrigin ? platformOriginsFor(apiOrigin)?.whatsapp : null)
    ?? httpsOrigin(process.env.WEB_URL) ?? NEXADLY_ORIGINS.whatsapp;
}

export function publicPageUrl(path: string): string {
  return new URL(path.startsWith("/") && !path.startsWith("//") ? path : "/", publicSiteOrigin()).href;
}

export function publicPageMetadata(path: string, title: string, description: string): Metadata {
  const url = publicPageUrl(path);
  const sharedTitle = `${title} · ${PUBLIC_BRAND}`;
  const image = { url: publicPageUrl("/opengraph-image"), width: 1200, height: 630,
    alt: `${PUBLIC_BRAND} — WhatsApp for Shopify, WooCommerce and e-commerce teams` };
  return {
    title: { absolute: sharedTitle }, description,
    alternates: { canonical: url },
    robots: { index: true, follow: true, googleBot: { index: true, follow: true } },
    openGraph: { type: "website", title: sharedTitle, description, url, siteName: PUBLIC_BRAND, locale: "en_IN", images: [image] },
    twitter: { card: "summary_large_image", title: sharedTitle, description, images: [image.url] },
  };
}

export const PUBLIC_STATIC_PATHS = [
  "/", "/features", "/industries", "/pricing", "/partners", "/docs", "/learn", "/mobile",
  "/whatsapp-cost-calculator", "/compare", "/contact-us", "/privacy-policy", "/terms-and-conditions", "/refund-cancellation", "/data-deletion",
] as const;
