import { publicPageMetadata } from "../../src/lib/publicSeo";
import Link from "next/link";
import { COMPARISONS } from "../../src/content/comparisons";
import { ArrowRight, Check, Minus, Wrench, X } from "lucide-react";
import { MarketingPageShell } from "../../src/components/marketing/MarketingShell";
import { PRODUCT_NAME } from "../../src/lib/brand";
import { customerPortalHref } from "../../src/lib/portalLinks";

export const metadata = publicPageMetadata("/compare", "Compare WhatsApp options", "How the official WhatsApp API with a full panel compares with the WhatsApp Business app, unofficial WhatsApp Web tools and building on the Cloud API yourself.");

// Comparison against kinds of tools, not named products (ADR-089): every
// cell is something that holds for the whole kind, and every PRODUCT cell
// is a feature that exists today.
type Mark = "yes" | "no" | "partly" | "build";
type Cell = Mark | [Mark, string];

const COLUMNS = [PRODUCT_NAME, "WhatsApp Business app", "Unofficial WhatsApp Web tools", "Cloud API on your own"] as const;

const ROWS: ReadonlyArray<{ feature: string; cells: readonly [Cell, Cell, Cell, Cell] }> = [
  { feature: "Built on Meta's official platform", cells: ["yes", "yes", ["no", "Automates WhatsApp Web, which WhatsApp's terms don't allow"], "yes"] },
  { feature: "Number eligibility and messaging quality still depend on Meta", cells: ["yes", "yes", "yes", "yes"] },
  { feature: "Message customers first with approved templates", cells: ["yes", ["partly", "Broadcast lists only reach people who saved your number"], ["partly", "Bulk sends risk the number"], "yes"] },
  { feature: "Shared inbox with a login and role per person", cells: ["yes", ["partly", "Linked devices share one account"], ["partly", "Varies by tool"], ["build", "You build the inbox"]] },
  { feature: "Several WhatsApp numbers in one panel", cells: ["yes", ["no", "Each number is managed on its own"], ["partly", "Varies by tool"], ["build", "You build it"]] },
  { feature: "Chatbots with questions, buttons and bookings", cells: ["yes", ["partly", "Greeting, away message and quick replies"], ["partly", "Varies by tool"], ["build", "You build the bot"]] },
  { feature: "Scheduled campaigns with delivered and read reports", cells: ["yes", "no", ["partly", "Varies by tool"], ["build", "You build the reports"]] },
  { feature: "Automatic reminders for bookings and payments", cells: ["yes", "no", ["partly", "Varies by tool"], ["build", "You build the scheduler"]] },
  { feature: "Shopify, WooCommerce, Razorpay and Google Sheets", cells: ["yes", "no", ["partly", "Varies by tool"], ["build", "You connect each one"]] },
  { feature: "Developer API and signed webhooks", cells: ["yes", "no", ["no", "No supported API"], ["yes", "Meta's raw API"]] },
  { feature: "STOP and opt-outs honoured everywhere", cells: ["yes", ["no", "You track it by hand"], ["no", "You track it by hand"], ["build", "You build it"]] },
  { feature: "Quality rating and messaging limits per number", cells: ["yes", "no", "no", ["partly", "In Meta's tools; you build alerts"]] },
];

const COSTS = [
  `${PRODUCT_NAME} plan + Meta's message charges`,
  "The app is free",
  "A tool fee; the number is at risk",
  "Meta's message charges + your build and hosting",
];

const MARK: Record<Mark, { label: string; Icon: typeof Check; tone: string }> = {
  yes: { label: "Yes", Icon: Check, tone: "bg-[#e7f4dc] text-[#2e5a12]" },
  no: { label: "No", Icon: X, tone: "bg-[#f9e3e3] text-[#8a1f1f]" },
  partly: { label: "Partly", Icon: Minus, tone: "bg-[#fdf1d8] text-[#7a5410]" },
  build: { label: "Build it", Icon: Wrench, tone: "bg-[#ecebff] text-[#3d3591]" },
};

function CellView({ cell }: { cell: Cell }) {
  const [mark, note] = Array.isArray(cell) ? cell : [cell, undefined];
  const { label, Icon, tone } = MARK[mark];
  return (
    <div>
      <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-bold ${tone}`}>
        <Icon aria-hidden="true" className="h-3.5 w-3.5" />{label}
      </span>
      {note && <p className="mt-1 text-xs leading-5 text-[#6c6c78]">{note}</p>}
    </div>
  );
}

export default function ComparePage() {
  return (
    <MarketingPageShell light>
      <section className="border-b border-[#e4e4eb] bg-[radial-gradient(ellipse_at_top_right,#e3efcc,transparent_58%),linear-gradient(145deg,#f9fbf4_40%,#f3faf6)] px-4 pb-12 pt-12 sm:px-6 lg:px-8 lg:pt-16">
        <div className="mx-auto max-w-7xl">
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#34571b]">Compare</p>
          <h1 className="nx-display mt-3 max-w-3xl text-[clamp(2rem,4vw,3.25rem)] leading-[1.08] text-[#17171f]">Which way of running WhatsApp fits your business?</h1>
          <p className="mt-4 max-w-2xl text-base leading-7 text-[#565663]">
            Most businesses start on the free app, some try a WhatsApp Web tool, and some build on Meta&apos;s API. Here&apos;s how they differ from running the official API with {PRODUCT_NAME}.
          </p>
        </div>
      </section>

      <section className="bg-white px-6 py-14"><div className="mx-auto max-w-7xl"><h2 className="text-3xl font-bold text-slate-950">Compare named platforms</h2><p className="mt-4 max-w-2xl text-sm leading-7 text-slate-600">Published capabilities, relevant questions and a practical test checklist. Check current plans with each provider.</p><div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">{COMPARISONS.map(c=><Link key={c.slug} href={`/compare/${c.slug}`} className="group flex flex-col rounded-[22px] border border-[#dfe7e2] bg-white p-6 transition hover:-translate-y-1 hover:border-[#8fc7a2] hover:shadow-[0_20px_44px_#14532d1f] motion-reduce:transform-none motion-reduce:transition-none"><span aria-hidden="true" className="mb-5 flex items-center gap-2 text-sm font-bold"><i className="grid size-11 place-items-center rounded-xl bg-[#15803d] not-italic text-white">N</i><span className="text-[#5b6670]">or</span><i className="grid size-11 place-items-center rounded-xl bg-[#eef1ef] not-italic text-[#1f2937]">{c.name.slice(0,1)}</i></span><h3 className="text-lg font-bold text-green-950">Nexadly vs {c.name}</h3><p className="mt-3 flex-1 text-[15px] leading-7 text-[#4b5563]">{c.focus}</p><span className="mt-5 inline-block text-sm font-semibold text-green-800">Read the comparison →</span></Link>)}</div></div></section>

      <section aria-labelledby="table-heading" className="px-4 py-12 sm:px-6 lg:px-8 lg:py-16">
        <div className="mx-auto max-w-7xl">
          <h2 id="table-heading" className="sr-only">Side-by-side comparison</h2>
          {/* Phones: one card per feature instead of a wide table. */}
          <ul className="space-y-3 md:hidden">
            {ROWS.map((row) => (
              <li key={row.feature} className="rounded-2xl border border-[#e4e4eb] bg-white p-4">
                <h3 className="font-bold text-[#17171f]">{row.feature}</h3>
                <dl className="mt-3 space-y-2.5">
                  {row.cells.map((cell, i) => (
                    <div key={i} className={`grid grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] gap-3 rounded-xl p-2 ${i === 0 ? "bg-[#f8fbf3]" : ""}`}>
                      <dt className={`text-sm ${i === 0 ? "font-bold text-[#34571b]" : "text-[#3f3f49]"}`}>{COLUMNS[i]}</dt>
                      <dd><CellView cell={cell} /></dd>
                    </div>
                  ))}
                </dl>
              </li>
            ))}
            <li className="rounded-2xl border border-[#e4e4eb] bg-white p-4">
              <h3 className="font-bold text-[#17171f]">What you pay</h3>
              <dl className="mt-3 space-y-2.5">
                {COSTS.map((c, i) => (
                  <div key={c} className={`grid grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] gap-3 rounded-xl p-2 ${i === 0 ? "bg-[#f8fbf3]" : ""}`}>
                    <dt className={`text-sm ${i === 0 ? "font-bold text-[#34571b]" : "text-[#3f3f49]"}`}>{COLUMNS[i]}</dt>
                    <dd className="text-sm text-[#3f3f49]">{c}</dd>
                  </div>
                ))}
              </dl>
            </li>
          </ul>
          <div className="hidden overflow-x-auto rounded-[20px] border border-[#e4e4eb] bg-white md:block">
            <table className="w-full min-w-[880px] border-collapse text-left text-sm">
              <caption className="sr-only">Features by option</caption>
              <thead>
                <tr className="border-b border-[#e4e4eb] bg-[#fbfcf8]">
                  <th scope="col" className="w-[26%] px-4 py-3 text-xs font-semibold uppercase tracking-wide text-[#6c6c78]">Feature</th>
                  {COLUMNS.map((c, i) => (
                    <th key={c} scope="col" className={`px-4 py-3 font-bold ${i === 0 ? "text-[#34571b]" : "text-[#17171f]"}`}>{c}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ececf2]">
                {ROWS.map((row) => (
                  <tr key={row.feature} className="align-top">
                    <th scope="row" className="px-4 py-3 font-semibold text-[#17171f]">{row.feature}</th>
                    {row.cells.map((cell, i) => (
                      <td key={i} className={`px-4 py-3 ${i === 0 ? "bg-[#f8fbf3]" : ""}`}><CellView cell={cell} /></td>
                    ))}
                  </tr>
                ))}
                <tr className="align-top">
                  <th scope="row" className="px-4 py-3 font-semibold text-[#17171f]">What you pay</th>
                  {COSTS.map((c, i) => <td key={c} className={`px-4 py-3 text-sm text-[#3f3f49] ${i === 0 ? "bg-[#f8fbf3]" : ""}`}>{c}</td>)}
                </tr>
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-xs leading-5 text-[#6c6c78]">
            General comparison as of November 2026. Meta&apos;s products change, so check{" "}
            <a className="underline" href="https://business.whatsapp.com/products/business-platform" target="_blank" rel="noreferrer">WhatsApp Business Platform</a> for the latest.
            Estimate message charges with the <Link className="underline" href="/whatsapp-cost-calculator">cost calculator</Link>.
          </p>
        </div>
      </section>

      <section aria-labelledby="choose-heading" className="border-y border-[#e4e4eb] bg-white px-4 py-14 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-7xl">
          <h2 id="choose-heading" className="nx-display text-3xl text-[#17171f]">An honest guide</h2>
          <div className="mt-8 grid gap-6 md:grid-cols-3">
            <div className="rounded-2xl border border-[#e4e4eb] p-5">
              <h3 className="font-bold text-[#17171f]">Stay on the app if…</h3>
              <p className="mt-2 text-sm leading-6 text-[#565663]">one or two people answer a handful of chats a day and you don&apos;t send campaigns. It&apos;s free and it works.</p>
            </div>
            <div className="rounded-2xl border border-[#dce9cf] bg-[#f6faef] p-5">
              <h3 className="font-bold text-[#17171f]">Move to {PRODUCT_NAME} when…</h3>
              <p className="mt-2 text-sm leading-6 text-[#565663]">a team shares the chats, you want reminders and campaigns to run themselves, or you need bookings, payments and reports in one place.</p>
            </div>
            <div className="rounded-2xl border border-[#e4e4eb] p-5">
              <h3 className="font-bold text-[#17171f]">Build on the API yourself if…</h3>
              <p className="mt-2 text-sm leading-6 text-[#565663]">you have developers and need something very specific. You can also mix: run the panel and use our <Link className="font-semibold text-[#34571b] underline underline-offset-4" href="/docs#api">API and webhooks</Link> for the custom parts.</p>
            </div>
          </div>
        </div>
      </section>

      <section className="border-t border-[#dce9cf] bg-[#f2f7e8] px-4 py-12 sm:px-6 lg:px-8">
        <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-5 md:flex-row md:items-center">
          <div>
            <h2 className="nx-display text-2xl text-[#17171f]">See it with your own number</h2>
            <p className="mt-2 text-sm leading-6 text-[#565663]">Create a free account, or browse <Link className="font-semibold text-[#34571b] underline underline-offset-4" href="/industries">how businesses like yours use it</Link>.</p>
          </div>
          <a href={customerPortalHref("/signup")} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[#34571b] px-5 py-3 text-sm font-bold text-white hover:bg-[#274313]">
            Create free account <ArrowRight aria-hidden="true" className="h-4 w-4" />
          </a>
        </div>
      </section>
    </MarketingPageShell>
  );
}
