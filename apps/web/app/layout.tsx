import type { Metadata } from "next";
import "../src/globals.css";
import { I18nProvider } from "../src/i18n/I18nProvider";
import { PRODUCT_NAME, PUBLIC_BRAND } from "../src/lib/brand";

export const metadata: Metadata = {
  title: {
    default: `${PUBLIC_BRAND} · WhatsApp Customer Operations`,
    template: `%s · ${PUBLIC_BRAND}`,
  },
  applicationName: PRODUCT_NAME,
  icons: { icon: { url: "/brand/nexadly-mark.png", type: "image/png" } },
  description:
    "Run WhatsApp sales, support, campaigns, AI agents, team routing, and partner operations from one governed workspace.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // lang/dir are seeded to the default here and updated client-side by the
  // I18nProvider once the saved locale hydrates (incl. RTL for ar/ur).
  return (
    <html lang="en" dir="ltr" className="h-full bg-[#f7f7fa]">
      <head>
        {/* Product type system */}
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          rel="preconnect"
          href="https://fonts.gstatic.com"
          crossOrigin="anonymous"
        />
        <link
          href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;600&family=Manrope:wght@600;700;800&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="h-full bg-[#f7f7fa] text-[#17171f] antialiased">
        <I18nProvider>{children}</I18nProvider>
      </body>
    </html>
  );
}
