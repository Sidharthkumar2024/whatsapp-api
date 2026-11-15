import { ArrowRight, Download, Smartphone } from "lucide-react";
import { MarketingPageShell } from "../../src/components/marketing/MarketingShell";
import { MobileInboxPreview } from "../../src/components/marketing/MobileInboxPreview";
import { PRODUCT_NAME } from "../../src/lib/brand";
import { ANDROID_PREVIEW_APK_URL, customerPortalHref } from "../../src/lib/portalLinks";

const devices = [
  {
    name: "Android",
    browser: "Chrome",
    steps: "Open the inbox in Chrome. In the menu, choose the option to create a shortcut, then add it to your Home screen.",
    guide: "https://support.google.com/chrome/answer/15085120",
  },
  {
    name: "iPhone",
    browser: "Safari",
    steps: "Open the inbox in Safari. In the share menu, choose Add to Home Screen, turn on Open as Web App if offered, then tap Add. Open it from your Home Screen to sign in.",
    guide: "https://support.apple.com/guide/iphone/bookmark-a-website-iph42ab2f3a7/ios",
  },
];

export const metadata = {
  title: "Android & iPhone",
  description: `Open the ${PRODUCT_NAME} team inbox on Android or install it on your iPhone Home Screen.`,
};

export default function MobilePage() {
  return (
    <MarketingPageShell>
      <section className="border-b border-[#e5e9df] bg-[#f2f7e8] px-4 py-16 sm:px-6 sm:py-20">
        <div className="mx-auto grid max-w-5xl items-center gap-10 sm:gap-14 md:grid-cols-[minmax(0,1fr)_minmax(0,0.86fr)]">
          <div className="text-center md:text-left">
            <span className="inline-flex items-center gap-2 rounded-full border border-[#d7e6ca] bg-white px-3 py-1.5 text-xs font-bold text-[#34571b]">
              <Smartphone aria-hidden="true" className="h-4 w-4" /> Android &amp; iPhone
            </span>
            <h1 className="nx-display mt-4 text-4xl text-[#17171f] sm:text-5xl">Your WhatsApp inbox on your phone</h1>
            <p className="mx-auto mt-4 max-w-xl text-base leading-7 text-[#565663]">
              Use {PRODUCT_NAME} in your mobile browser to open your assigned conversations and reply from your account.
            </p>
            <a href={customerPortalHref("/inbox")} className="mt-7 inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#34571b] px-5 py-3 text-sm font-semibold text-white hover:bg-[#274313]">
              Open team inbox <ArrowRight aria-hidden="true" className="h-4 w-4" />
            </a>
            <a href={ANDROID_PREVIEW_APK_URL} className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-xl border border-[#34571b] px-5 py-3 text-sm font-semibold text-[#34571b] md:ms-3">
              <Download aria-hidden="true" className="h-4 w-4" /> Download Android preview
            </a>
            <p className="mt-5 text-sm leading-6 text-[#565663]">Try a sample reply in the interactive demo. Your reply stays on this page.</p>
          </div>
          <MobileInboxPreview />
        </div>
      </section>
      <section aria-label="Phone setup" className="mx-auto max-w-5xl px-4 py-12 sm:px-6 sm:py-16">
        <div className="grid gap-4 sm:grid-cols-2">
          {devices.map((device) => (
            <article key={device.name} className="rounded-2xl border border-[#e4e4eb] bg-white p-6">
              <p className="text-sm font-semibold text-[#34571b]">{device.browser}</p>
              <h2 className="nx-display mt-2 text-2xl">{device.name}</h2>
              <p className="mt-3 text-sm leading-6 text-[#565663]">{device.steps}</p>
              <a href={device.guide} className="mt-4 inline-block text-sm font-semibold text-[#5147c3] underline">{device.browser} shortcut guide</a>
            </article>
          ))}
        </div>
        <p className="mt-6 rounded-xl border border-[#e4e4eb] bg-white px-5 py-4 text-sm leading-6 text-[#565663]">
          On iOS or iPadOS 16.4 or later, open the installed app and use Notifications to turn on alerts for this device when available.
        </p>
      </section>
    </MarketingPageShell>
  );
}
