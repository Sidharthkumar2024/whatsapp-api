import Image from "next/image";
import { PRODUCT_NAME } from "../lib/brand";

/**
 * The Nexadly name with its ribbon N as the first letter, on a transparent background.
 * "light" is for dark surfaces; "auto" follows the workspace theme.
 */
export function NexadlyLogo({ tone = "auto", height = 26 }: { tone?: "dark" | "light" | "auto"; height?: number }) {
  const size = { width: Math.round(height * 604 / 158), height };
  if (tone !== "auto") return <Image src={tone === "light" ? "/brand/nexadly-logo-light.png" : "/brand/nexadly-logo.png"} alt={PRODUCT_NAME} {...size} className="flex-none" />;
  return <>
    <Image src="/brand/nexadly-logo.png" alt={PRODUCT_NAME} {...size} className="nx-logo-on-light flex-none" />
    <Image src="/brand/nexadly-logo-light.png" alt={PRODUCT_NAME} {...size} className="nx-logo-on-dark flex-none" />
  </>;
}
