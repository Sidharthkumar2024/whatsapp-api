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
  const branded = title.includes(PUBLIC_BRAND) ? title : `${title} · ${PUBLIC_BRAND}`;
  // Search results cut long titles, so a long one keeps its own words and drops the brand.
  const sharedTitle = branded.length > 65 ? title : branded;
  const index = process.env.SITE_INDEXING !== "private";
  const image = publicPageUrl("/demos/nexadly-saas-tour-poster.jpg");
  return {
    title: { absolute: sharedTitle }, description,
    alternates: { canonical: url },
    robots: { index, follow: index, googleBot: { index, follow: index } },
    openGraph: { type: path.startsWith("/blog/") ? "article" : "website", title: sharedTitle, description, url, siteName: PUBLIC_BRAND, locale: "en_IN", images: [{ url: image, width: 1280, height: 720, alt: "Nexadly sample customer automation workspace" }] },
    twitter: { card: "summary_large_image", title: sharedTitle, description, images: [image] },
  };
}

export const PUBLIC_STATIC_PATHS = [
  "/", "/features", "/solutions", "/industries", "/integration-library", "/pricing", "/partners", "/partners/white-label", "/partners/reseller", "/docs", "/learn", "/mobile",
  "/whatsapp-for-ecommerce", "/whatsapp-cost-calculator", "/compare", "/contact-us", "/privacy-policy", "/terms-and-conditions", "/refund-cancellation", "/data-deletion",
] as const;
