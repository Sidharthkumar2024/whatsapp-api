import { ImageResponse } from "next/og";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { PUBLIC_BRAND } from "../src/lib/brand";

export const alt = "Nexa Flow by Nexadly — WhatsApp for Shopify, WooCommerce and e-commerce teams";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function OpenGraphImage() {
  const asset = "public/brand/nexadly-app-192.png";
  const mark = await readFile(join(process.cwd(), asset))
    .catch(() => readFile(join(process.cwd(), "apps/web", asset)));
  return new ImageResponse(
    <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", padding: "60px 72px", background: "#f3f8f1", color: "#14271b", borderBottom: "16px solid #18703c" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 24 }}>
        {/* Fixed official brand asset; this is a share card, not a product screenshot. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`data:image/png;base64,${mark.toString("base64")}`} width={72} height={72} alt="" />
        <span style={{ fontSize: 32, fontWeight: 700 }}>{PUBLIC_BRAND}</span>
      </div>
      <div style={{ display: "flex", flexDirection: "column", marginTop: 48, fontSize: 74, lineHeight: 1.08, fontWeight: 700, letterSpacing: -3 }}>
        <span>WhatsApp for</span><span style={{ color: "#18703c" }}>e-commerce teams.</span>
      </div>
      <div style={{ display: "flex", marginTop: 32, fontSize: 28, color: "#46614e" }}>Shopify · WooCommerce · Shared team inbox</div>
      <div style={{ display: "flex", marginTop: "auto", fontSize: 22, color: "#46614e" }}>Customer conversations. Connected workflows.</div>
    </div>, size,
  );
}
