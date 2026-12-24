"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { lastPortalTheme } from "./PortalAppearance";
import { PortalLoading } from "./PortalLoading";

const PUBLIC_PAGES = new Set([
  "", "login", "signup", "reset-password", "verify-email", "pricing", "support", "docs", "api-docs", "mobile", "features", "solutions",
  "industries", "platform-products", "product-tour", "blog", "book", "compare", "contact-us", "help", "help-center", "p", "whatsapp-for-ecommerce",
  "whatsapp-cost-calculator", "privacy-policy", "terms-and-conditions", "refund-cancellation", "data-deletion",
]);

/** Keeps the portal's outline between portal pages; public pages keep the plain one. */
export function RouteLoading({ children }: { children: ReactNode }) {
  const page = (usePathname() ?? "/").split("/")[1] ?? "";
  return lastPortalTheme() && !PUBLIC_PAGES.has(page) ? <PortalLoading /> : <>{children}</>;
}
