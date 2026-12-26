import { WorkspaceBoundary } from "../src/components/WorkspaceBoundary";
import { WhatsAppCalling } from "../src/components/WhatsAppCalling";
import { AuthRecoveryProvider } from "../src/components/AuthRecoveryProvider";
import { SaveToast } from "../src/components/SaveToast";
import { ConnectedPopup } from "../src/components/ConnectedPopup";
import { HashTarget } from "../src/components/HashTarget";
import type { Metadata } from "next";
import "../src/globals.css";
import { I18nProvider } from "../src/i18n/I18nProvider";
import { PRODUCT_NAME, PUBLIC_BRAND } from "../src/lib/brand";
import { publicSiteOrigin } from "../src/lib/publicSeo";

export const metadata: Metadata = {
  metadataBase: new URL(publicSiteOrigin()),
  // Public content pages explicitly opt in; auth and private portals stay out.
  robots: { index: false, follow: false, googleBot: { index: false, follow: false } },
  title: {
    default: `${PUBLIC_BRAND} · WhatsApp Customer Operations`,
    template: `%s · ${PUBLIC_BRAND}`,
  },
  applicationName: PRODUCT_NAME,
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: PRODUCT_NAME },
  icons: {
    icon: { url: "/brand/nexadly-mark.png", type: "image/png" },
    apple: { url: "/brand/nexadly-app-192.png", type: "image/png" },
  },
  description:
    "Run WhatsApp sales, support, campaigns, AI agents, team routing, and partner operations in one business portal.",
};

// Run before the first paint so authenticated pages have a themed canvas
// while the client shell and session are still loading.
const portalCanvasScript = `(() => {
  const path = location.pathname;
  if (path === "/" || ["login", "signup", "pricing", "support", "docs", "mobile"].includes(path.split("/")[1])) return;
  const cookie = document.cookie.split("; ").find((entry) => entry.startsWith("nx-theme="));
  let preference = cookie?.slice(9);
  try {
    if (!["dark", "light", "system"].includes(preference)) preference = localStorage.getItem("nx-theme");
  } catch {}
  if (preference === "dark" || (preference !== "light" && matchMedia("(prefers-color-scheme: dark)").matches)) {
    document.documentElement.dataset.portalCanvas = "dark";
  }
})();`;

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // lang/dir are seeded to the default here and updated client-side by the
  // I18nProvider once the saved locale hydrates (incl. RTL for ar/ur).
  return (
    <html lang="en" dir="ltr" className="h-full" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: portalCanvasScript }} />
        {/* Product type system */}
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          rel="preconnect"
          href="https://fonts.gstatic.com"
          crossOrigin="anonymous"
        />
        <link
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600&family=Manrope:wght@600;700;800&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap"
          rel="stylesheet"
        />
        {/* React keeps large streamed content hidden until its script runs.
            Without JavaScript, show that content instead of the loading fallback. */}
        <noscript>
          <style dangerouslySetInnerHTML={{ __html: `div[hidden][id^="S:"]{display:block!important}[data-route-loading]{display:none!important}` }} />
        </noscript>
      </head>
      <body className="h-full antialiased">
        <HashTarget />
        <I18nProvider><AuthRecoveryProvider><WorkspaceBoundary>{children}</WorkspaceBoundary><WhatsAppCalling /><SaveToast /><ConnectedPopup /></AuthRecoveryProvider></I18nProvider>
      </body>
    </html>
  );
}
