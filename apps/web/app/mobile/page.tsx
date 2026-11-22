import { ArrowRight, Download, ExternalLink, ShieldCheck, Smartphone } from "lucide-react";
import { MarketingPageShell } from "../../src/components/marketing/MarketingShell";
import { MobileInboxPreview } from "../../src/components/marketing/MobileInboxPreview";
import { PRODUCT_NAME } from "../../src/lib/brand";
import { ANDROID_INBOX_PREVIEW_APK_URL, ANDROID_PREVIEW_APK_URL, customerPortalHref } from "../../src/lib/portalLinks";

const primaryAction = "inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[#34571b] px-5 py-3 text-sm font-semibold text-white hover:bg-[#274313] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#34571b]";
const secondaryAction = "inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-[#bdcead] bg-white px-5 py-3 text-sm font-semibold text-[#34571b] hover:bg-[#eaf2e3] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#34571b]";
const safariGuide = "https://support.apple.com/guide/iphone/bookmark-a-website-iph42ab2f3a7/ios";

export const metadata = {
  title: "Android & iPhone",
  description: `Download the ${PRODUCT_NAME} Android preview or use the team inbox in Safari on iPhone.`,
};

export default function MobilePage() {
  const inboxHref = customerPortalHref("/inbox");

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
              Manage conversations and assigned tasks on your phone with the {PRODUCT_NAME} Android preview or the team inbox in Safari.
            </p>
            <div className="mt-7 flex flex-col justify-center gap-3 sm:flex-row md:justify-start">
              <a href={ANDROID_PREVIEW_APK_URL} className={primaryAction}>
                <Download aria-hidden="true" className="h-4 w-4" /> Download Android preview
              </a>
              <a href={inboxHref} className={secondaryAction}>
                Open team inbox <ArrowRight aria-hidden="true" className="h-4 w-4" />
              </a>
            </div>
            <p className="mt-4 text-sm leading-6 text-[#565663]">Replies in the interactive preview stay on this page.</p>
          </div>
          <MobileInboxPreview />
        </div>
      </section>
      <section aria-labelledby="mobile-device-heading" className="mx-auto max-w-5xl px-4 py-12 sm:px-6 sm:py-16">
        <h2 id="mobile-device-heading" className="nx-display mb-6 text-3xl text-[#17171f]">Choose your device</h2>
        <div className="grid gap-5 sm:grid-cols-2">
          <article aria-labelledby="android-mobile-heading" className="flex min-w-0 flex-col rounded-2xl border border-[#d7e6ca] bg-[#f7faf2] p-5 sm:p-7">
            <div className="flex items-center justify-between gap-3">
              <Smartphone aria-hidden="true" className="h-7 w-7 text-[#34571b]" />
              <span className="rounded-full border border-[#d7e6ca] bg-white px-3 py-1 text-xs font-semibold text-[#34571b]">Preview 0.2.1</span>
            </div>
            <h3 id="android-mobile-heading" className="nx-display mt-5 text-2xl text-[#17171f]">Android</h3>
            <p className="mt-3 text-sm leading-6 text-[#565663]">Download the APK, open it on your Android phone and sign in with your existing workspace account.</p>
            <a href={ANDROID_PREVIEW_APK_URL} className={`${primaryAction} mt-5 sm:self-start`}>
              <Download aria-hidden="true" className="h-4 w-4 shrink-0" /> Download Android APK
            </a>
            <a href={ANDROID_INBOX_PREVIEW_APK_URL} aria-describedby="inbox-preview-details" className={`${secondaryAction} mt-3 sm:self-start`}>
              <Download aria-hidden="true" className="h-4 w-4 shrink-0" /> Download Inbox preview (ARM64)
            </a>
            <p id="inbox-preview-details" className="mt-2 text-sm leading-6 text-[#565663]">
              Test the new Inbox on an ARM64 Android phone. Push notifications are unavailable in this build.
            </p>
            <div className="mt-5 flex items-start gap-2 rounded-xl bg-white p-3 text-xs leading-5 text-[#565663]">
              <ShieldCheck aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-[#34571b]" />
              <p>Android may ask you to allow APK installs from your browser. Calling requires an enabled workspace and the app to stay open. Background push is disabled in this preview.</p>
            </div>
          </article>
          <article aria-labelledby="iphone-mobile-heading" className="flex min-w-0 flex-col rounded-2xl border border-[#e4e4eb] bg-white p-5 sm:p-7">
            <div className="flex items-center justify-between gap-3">
              <Smartphone aria-hidden="true" className="h-7 w-7 text-[#6c6c78]" />
              <span className="rounded-full border border-[#e4e4eb] bg-[#f7f7fa] px-3 py-1 text-xs font-semibold text-[#565663]">Safari web app</span>
            </div>
            <h3 id="iphone-mobile-heading" className="nx-display mt-5 text-2xl text-[#17171f]">iPhone</h3>
            <p className="mt-3 text-sm leading-6 text-[#565663]">Sign in to your team inbox in Safari. The native iPhone release is awaiting Apple signing and TestFlight distribution.</p>
            <a href={inboxHref} className={`${secondaryAction} mt-5 sm:self-start`}>
              Open web inbox <ArrowRight aria-hidden="true" className="h-4 w-4 shrink-0" />
            </a>
            <details className="mt-5 rounded-xl border border-[#e4e4eb] bg-[#f7f7fa] text-[#17171f]">
              <summary className="min-h-11 cursor-pointer rounded-xl px-3 py-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#34571b]">Add to Home Screen in Safari</summary>
              <div className="space-y-3 px-3 pb-3">
                <p className="text-sm leading-6 text-[#565663]">Open the inbox in Safari and share the page. Choose <strong>Add to Home Screen</strong>, enable <strong>Open as Web App</strong> if offered, then tap <strong>Add</strong>.</p>
                <a href={safariGuide} target="_blank" rel="noopener noreferrer" className={secondaryAction}>
                  Apple’s Safari guide <ExternalLink aria-hidden="true" className="h-4 w-4 shrink-0" />
                </a>
              </div>
            </details>
          </article>
        </div>
      </section>
    </MarketingPageShell>
  );
}
