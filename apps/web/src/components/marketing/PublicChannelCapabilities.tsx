import Link from "next/link";
import { isMetaPublicConnectPaused } from "../../lib/metaPublicAvailability";
import { ArrowRight, Globe } from "lucide-react";
import { Glyph, type GlyphSpec } from "./v3/Glyph";

const channels: ReadonlyArray<{ name: string; glyph: GlyphSpec; description: string }> = [
  { name: "WhatsApp", glyph: { brand: "whatsapp" }, description: "Connect an eligible number through the official Cloud API. Your plan’s published connected-number allowance applies; Meta setup and messaging charges are separate." },
  { name: "Instagram", glyph: { brand: "instagram" }, description: "Connect the intended professional account and verify provider permissions. Check your account’s channel access before relying on DMs or comment automation." },
  { name: "Facebook Messenger", glyph: { brand: "messenger" }, description: "Connect an authorized Facebook Page and verify messaging permissions. Saved settings and a successful live reply are separate checks." },
  { name: "Website live chat", glyph: { Icon: Globe, color: "#166534" }, description: "Create a widget in your business account and install it on your website. Test a visitor message to confirm the installation reaches your Inbox." },
];

export function PublicChannelCapabilities() {
  const socialPending = isMetaPublicConnectPaused("social");
  const visibleChannels = channels.filter(channel => !socialPending || !["Instagram", "Facebook Messenger"].includes(channel.name));
  return <section aria-labelledby="plan-channel-heading" className="border-y border-slate-200 bg-slate-50 px-4 py-14 sm:px-6 lg:px-8">
    <div className="mx-auto max-w-7xl">
      <h2 id="plan-channel-heading" className="text-3xl font-semibold tracking-tight text-slate-950">Channels and your plan</h2>
      <p className="mt-3 max-w-3xl text-sm leading-7 text-slate-600">Plan prices and quotas come from the published catalog above. Channel access also depends on platform settings, your account permissions and the provider connection. Check Connected channels after sign-in.</p>
      <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{visibleChannels.map(channel => <article key={channel.name} className="flex min-w-0 flex-col rounded-2xl border border-slate-200 bg-white p-5">
        <Glyph spec={channel.glyph} className="h-7 w-7" />
        <h3 className="mt-4 font-semibold text-slate-950">{channel.name}</h3>
        <p className="mt-2 text-xs font-semibold text-[#166534]">Configuration required</p>
        <p className="mt-3 text-sm leading-6 text-slate-600">{channel.description}</p>
      </article>)}</div>
      <div className="mt-5 grid gap-4 rounded-2xl border border-slate-200 bg-white p-5 text-sm leading-6 text-slate-600 md:grid-cols-2">
        <div><h3 className="font-semibold text-slate-950">Telegram is unavailable</h3><p className="mt-1">Telegram is not currently an Inbox channel in Nexa Flow. Email campaigns and SMS are separate modules when enabled; they are not two-way shared Inbox channels.</p></div>
        <div><h3 className="font-semibold text-slate-950">Check your connection requirements</h3><p className="mt-1">{socialPending ? "Confirm your WhatsApp number allowance and website setup requirements before choosing a plan." : "The catalog does not publish separate Instagram, Messenger or website connection counts. Confirm a channel-specific requirement before choosing a plan."}</p><Link href="/contact-us" className="mt-2 inline-flex min-h-11 items-center gap-2 rounded-lg font-semibold text-[#166534] focus-visible:outline-2 focus-visible:outline-offset-2">Ask about your setup<ArrowRight size={15} aria-hidden="true" /></Link></div>
      </div>
      <Link href="/features/channels" className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-lg text-sm font-semibold text-[#166534] focus-visible:outline-2 focus-visible:outline-offset-2">Explore connected-channel workflows<ArrowRight size={15} aria-hidden="true" /></Link>
    </div>
  </section>;
}
