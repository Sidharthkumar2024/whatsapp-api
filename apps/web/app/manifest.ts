import type { MetadataRoute } from "next";
import { PRODUCT_NAME } from "../src/lib/brand";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/inbox",
    name: `${PRODUCT_NAME} Inbox`,
    short_name: PRODUCT_NAME,
    start_url: "/inbox",
    scope: "/",
    display: "standalone",
    background_color: "#111a17",
    theme_color: "#111a17",
    icons: [
      { src: "/brand/nexadly-app-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/brand/nexadly-app-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
    ],
  };
}
