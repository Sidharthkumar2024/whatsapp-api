import { PublicAppLinks } from "../../src/components/marketing/PublicAppLinks";
import { publicPageMetadata } from "../../src/lib/publicSeo";
import { ArrowRight, Download, ExternalLink, MonitorSmartphone, ShieldCheck, Smartphone } from "lucide-react";
import { MarketingPageShell } from "../../src/components/marketing/MarketingShell";
import { MobileInboxPreview } from "../../src/components/marketing/MobileInboxPreview";
import { PRODUCT_NAME } from "../../src/lib/brand";
import { ANDROID_PREVIEW_APK_URL, ANDROID_PREVIEW_VERSION, customerPortalHref } from "../../src/lib/portalLinks";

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

export const metadata = publicPageMetadata("/mobile", "Android & iPhone", `Download the native ${PRODUCT_NAME} Android preview and check availability of the iPhone app.`);

export default function MobilePage() {
  return (
    <MarketingPageShell>
      <section className="border-b border-[#e5e9df] bg-[#f2f7e8] px-4 py-16 sm:px-6 sm:py-20">
        <div className="mx-auto grid max-w-5xl items-center gap-10 sm:gap-14 md:grid-cols-[minmax(0,1fr)_minmax(0,0.86fr)]">
          <div className="text-center md:text-left">
            <span className="inline-flex items-center gap-2 rounded-full border border-[#d7e6ca] bg-white px-3 py-1.5 text-xs font-bold text-[#34571b]">
              <Smartphone aria-hidden="true" className="h-4 w-4" /> Android &amp; iPhone
            </span>
            <h1 className="nx-display mt-4 text-4xl text-[#17171f] sm:text-5xl">Your team inbox. Ready to go.</h1>
            <p className="mx-auto mt-4 max-w-xl text-base leading-7 text-[#565663]">
              Try the native {PRODUCT_NAME} Android preview to manage conversations and assigned tasks from your phone. The iPhone app is being prepared for signed distribution.
            </p>
            <div className="mt-7 flex flex-col justify-center gap-3 sm:flex-row md:justify-start">
              <a href={ANDROID_PREVIEW_APK_URL} title="Download the current Android preview APK" aria-label="Play Store — current Android APK download" className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[#34571b] px-5 py-3 text-sm font-semibold text-white hover:bg-[#274313] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#34571b]">
                <Download aria-hidden="true" className="h-4 w-4" /> Play Store
              </a>
              <PublicAppLinks />
              <a href={customerPortalHref("/inbox")} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-[#bdcead] bg-white px-5 py-3 text-sm font-semibold text-[#34571b] hover:bg-[#eaf2e3] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#34571b]">
                Open team inbox <ArrowRight aria-hidden="true" className="h-4 w-4" />
              </a>
            </div>
            <p className="mt-4 text-xs leading-5 text-[#565663]">Android preview {ANDROID_PREVIEW_VERSION} · Calling works while the app is open and your business has enabled it. Sign in and allow notifications to set up WhatsApp message alerts.</p>
            <p className="mt-5 text-sm leading-6 text-[#565663]">Explore the interactive sample alongside. Sample replies stay on this page.</p>
          </div>
          <MobileInboxPreview />
        </div>
      </section>
      <section aria-label="Native mobile apps" className="mx-auto max-w-5xl px-4 py-12 sm:px-6 sm:py-16">
        <div className="mb-6">
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-[#34571b]">Native mobile apps</p>
          <h2 className="nx-display mt-2 text-3xl text-[#17171f]">Choose your device</h2>
        </div>
        <div className="grid gap-5 sm:grid-cols-2">
          <article className="flex flex-col rounded-2xl border border-[#d7e6ca] bg-[#f7faF2] p-6 sm:p-7">
            <div className="flex items-center justify-between gap-3">
              <Smartphone aria-hidden="true" className="h-7 w-7 text-[#34571b]" />
              <span className="rounded-full border border-[#d7e6ca] bg-white px-3 py-1 text-xs font-semibold text-[#34571b]">Preview available</span>
            </div>
            <h3 className="nx-display mt-5 text-2xl text-[#17171f]">Android</h3>
            <p className="mt-3 text-sm leading-6 text-[#565663]">Download the APK, open it on your Android phone and sign in with your existing account.</p>
            <div className="mt-5 flex items-start gap-2 rounded-xl bg-white p-3 text-xs leading-5 text-[#565663]">
              <ShieldCheck aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-[#34571b]" />
              <p>Install the APK and sign in to your account. For message alerts, open Notification settings from your Inbox account menu, choose Set up alerts and allow notifications.</p>
            </div>
          </article>
          <article className="flex flex-col rounded-2xl border border-[#e4e4eb] bg-white p-6 sm:p-7">
            <div className="flex items-center justify-between gap-3">
              <Smartphone aria-hidden="true" className="h-7 w-7 text-[#6c6c78]" />
              <span className="rounded-full border border-[#e4e4eb] bg-[#f7f7fa] px-3 py-1 text-xs font-semibold text-[#565663]">In preparation</span>
            </div>
            <h3 className="nx-display mt-5 text-2xl text-[#17171f]">iPhone</h3>
            <p className="mt-3 text-sm leading-6 text-[#565663]">The native iPhone app is not available for download yet. Apple signing and TestFlight distribution must be completed before an install link can be published.</p>
            <p className="mt-5 rounded-xl bg-[#f7f7fa] p-3 text-xs leading-5 text-[#565663]">You can use the team inbox in your browser while the native release is being prepared.</p>
          </article>
        </div>
      </section>
      <section aria-label="Optional browser shortcuts" className="border-t border-[#e5e9df] bg-[#f7f7fa]">
        <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6 sm:py-12">
          <div className="flex items-start gap-3">
            <MonitorSmartphone aria-hidden="true" className="mt-1 h-5 w-5 shrink-0 text-[#34571b]" />
            <div>
              <h2 className="nx-display text-2xl text-[#17171f]">Prefer a browser shortcut?</h2>
              <p className="mt-2 text-sm leading-6 text-[#565663]">These optional guides add the website to your Home Screen. They do not install the native Android or iPhone app.</p>
            </div>
          </div>
          <div className="mt-6 grid gap-4 sm:grid-cols-2">
          {devices.map((device) => (
            <article key={device.name} className="rounded-2xl border border-[#e4e4eb] bg-white p-6">
              <h3 className="text-base font-bold text-[#17171f]">{device.browser} on {device.name}</h3>
              <p className="mt-3 text-sm leading-6 text-[#565663]">{device.steps}</p>
              <a href={device.guide} target="_blank" rel="noopener noreferrer" className="mt-5 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-[#d7e6ca] bg-[#f7faf2] px-4 py-3 text-sm font-semibold text-[#34571b] hover:bg-[#eaf2e3] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#34571b]">
                {device.browser} shortcut guide <ExternalLink aria-hidden="true" className="h-4 w-4" />
              </a>
            </article>
          ))}
          </div>
        </div>
      </section>
    </MarketingPageShell>
  );
}
