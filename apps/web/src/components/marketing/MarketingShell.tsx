import Link from "next/link";
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  Menu,
  MessageCircle,
  Sparkles,
  Users,
} from "lucide-react";
import { customerPortalHref, partnerPortalHref } from "../../lib/portalLinks";

const navItems = [
  { label: "Product", href: "/#product" },
  { label: "Solutions", href: "/#solutions" },
  { label: "Docs", href: "/docs" },
  { label: "Pricing", href: "/pricing" },
  { label: "Mobile", href: "/#mobile" },
];

const featureItems = [
  ["Shared inbox", "/features/inbox", "Route and resolve every conversation"],
  ["Broadcasts", "/features/campaigns", "Reach consented customer segments"],
  ["WhatsApp flows", "/features/workflows", "Build no-code customer journeys"],
  ["E-commerce", "/features/integrations", "Catalog, orders, payments and shipping"],
  ["Payments", "/features/integrations", "Collect and reconcile WhatsApp payments"],
  ["Drip campaigns", "/features/campaigns", "Automate timed follow-up sequences"],
  ["AI chatbot", "/features/ai-agents", "Grounded replies with human control"],
  ["AI copilot", "/features/ai-agents", "Help agents respond faster"],
  ["Click-to-WhatsApp ads", "/features/analytics", "Track ads to conversations"],
  ["QR codes", "/features/integrations", "Capture opt-ins from every surface"],
  ["Link generator", "/features/integrations", "Create trackable WhatsApp entry links"],
  ["Website widget", "/features/inbox", "Turn site visitors into inbox conversations"],
] as const;

const industryItems = [
  ["Automotive", "Lead qualification and service reminders"],
  ["Education", "Admissions, counselling, and student updates"],
  ["Travel", "Itineraries, support, and booking follow-ups"],
  ["Real estate", "Property enquiries and site-visit scheduling"],
  ["Finance", "Consent-led customer servicing"],
  ["Healthcare", "Appointments and care reminders"],
  ["E-commerce", "Catalog, cart recovery, and order updates"],
  ["Agencies", "Multi-client operations and white label"],
] as const;

export function MarketingHeader() {
  const loginHref = customerPortalHref("/login");
  const signupHref = customerPortalHref("/signup");
  const demoHref = "/contact-us";

  return (
    <header className="sticky top-0 z-40 bg-[#f7f7fa]/88 px-3 py-3 backdrop-blur-xl sm:px-5">
      <div className="mx-auto flex h-[64px] max-w-7xl items-center justify-between rounded-2xl border border-white/90 bg-white/92 px-3 shadow-[0_10px_35px_rgba(24,24,38,.08)] sm:px-4 lg:px-5">
        <Link href="/" className="flex items-center gap-3" aria-label="NexaFlow AI home">
          <span className="nx-brand-orb flex h-9 w-9 items-center justify-center rounded-xl text-white">
            <MessageCircle className="h-[18px] w-[18px]" />
          </span>
          <span className="flex flex-col leading-none">
            <span className="text-[15px] font-extrabold tracking-[-0.03em] text-[#17171f]">
              NexaFlow
            </span>
            <span className="nx-mono mt-1 text-[8px] font-semibold text-[#777783]">Customer OS</span>
          </span>
        </Link>
        <nav className="hidden items-center gap-1 text-sm font-semibold text-[#5f5f6b] lg:flex">
          <Link href="/#product" className="rounded-xl px-3 py-2.5 hover:bg-[#f5f5f9] hover:text-[#17171f]">
            Product
          </Link>
          <details className="group relative">
            <summary className="flex cursor-pointer list-none items-center gap-1 rounded-xl px-3 py-2.5 hover:bg-[#f5f5f9] hover:text-[#17171f]">
              Features <ChevronDown className="h-3.5 w-3.5 transition group-open:rotate-180" />
            </summary>
            <div className="absolute left-1/2 top-12 grid w-[620px] -translate-x-1/2 grid-cols-3 gap-2 rounded-2xl border border-[#e4e4eb] bg-white p-3 shadow-[0_24px_70px_rgba(31,29,73,.16)]">
              {featureItems.map(([label, href, description]) => (
                <Link key={href} href={href} className="rounded-xl p-3 hover:bg-[#f7f7fa]">
                  <span className="block text-sm font-bold text-[#17171f]">{label}</span>
                  <span className="mt-1 block text-xs font-normal leading-5 text-[#777783]">{description}</span>
                </Link>
              ))}
            </div>
          </details>
          <details className="group relative">
            <summary className="flex cursor-pointer list-none items-center gap-1 rounded-xl px-3 py-2.5 hover:bg-[#f5f5f9] hover:text-[#17171f]">
              Industries <ChevronDown className="h-3.5 w-3.5 transition group-open:rotate-180" />
            </summary>
            <div className="absolute left-1/2 top-12 grid w-[540px] -translate-x-1/2 grid-cols-2 gap-2 rounded-2xl border border-[#e4e4eb] bg-white p-3 shadow-[0_24px_70px_rgba(31,29,73,.16)]">
              {industryItems.map(([label, description]) => (
                <Link key={label} href="/#solutions" className="rounded-xl p-3 hover:bg-[#f7f7fa]">
                  <span className="block text-sm font-bold text-[#17171f]">{label}</span>
                  <span className="mt-1 block text-xs font-normal leading-5 text-[#777783]">{description}</span>
                </Link>
              ))}
            </div>
          </details>
          {navItems.slice(1).map((item) => (
            <Link key={item.href} href={item.href} className="rounded-xl px-3 py-2.5 transition hover:bg-[#f5f5f9] hover:text-[#17171f]">
              {item.label}
            </Link>
          ))}
        </nav>
        <div className="flex items-center gap-2">
          <a
            href={loginHref}
            className="hidden rounded-xl px-3.5 py-2.5 text-sm font-semibold text-[#555560] hover:bg-[#f4f4f8] hover:text-[#17171f] sm:inline-flex"
          >
            Log in
          </a>
          <Link
            href={demoHref}
            className="hidden rounded-xl border border-[#d9d9e2] bg-white px-3.5 py-2.5 text-sm font-semibold text-[#555560] hover:border-[#bdb9f2] hover:text-[#17171f] xl:inline-flex"
          >
            Book demo
          </Link>
          <a
            href={signupHref}
            className="inline-flex items-center gap-2 rounded-xl bg-[#1769e0] px-4 py-2.5 text-sm font-semibold text-white shadow-[0_8px_24px_rgba(23,105,224,.22)] transition hover:-translate-y-0.5 hover:bg-[#125cc7]"
          >
            Start free
            <ArrowRight className="h-4 w-4" />
          </a>
          <details className="group relative lg:hidden">
            <summary className="inline-flex h-10 w-10 cursor-pointer list-none items-center justify-center rounded-xl border border-[#e4e4eb] text-[#5c5c68]" aria-label="Open navigation">
              <Menu className="h-5 w-5" />
            </summary>
            <div className="absolute right-0 top-12 w-[min(88vw,340px)] rounded-2xl border border-[#e4e4eb] bg-white p-3 shadow-[0_24px_70px_rgba(31,29,73,.16)]">
              {[...navItems, { label: "Features", href: "/#product" }, { label: "Industries", href: "/#solutions" }, { label: "Book demo", href: demoHref }].map((item) => (
                <Link key={`${item.label}-${item.href}`} href={item.href} className="block rounded-xl px-3 py-3 text-sm font-semibold text-[#555560] hover:bg-[#f7f7fa] hover:text-[#17171f]">
                  {item.label}
                </Link>
              ))}
              <div className="my-2 h-px bg-[#ececf2]" />
              <a href={loginHref} className="block rounded-xl px-3 py-3 text-sm font-semibold text-[#555560] hover:bg-[#f7f7fa]">
                Log in
              </a>
              <Link href={partnerPortalHref("/login")} className="flex items-center gap-2 rounded-xl px-3 py-3 text-sm font-semibold text-[#5147c3] hover:bg-[#eeedff]">
                <Users className="h-4 w-4" /> Partner login
              </Link>
            </div>
          </details>
        </div>
      </div>
    </header>
  );
}

export function MarketingFooter() {
  return (
    <footer className="border-t border-[#2b2b36] bg-[#12121a] text-[#c2c2cc]">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-12 sm:px-6 md:grid-cols-[1.2fr_2fr] lg:px-8">
        <div>
          <div className="flex items-center gap-3">
            <span className="nx-brand-orb flex h-9 w-9 items-center justify-center rounded-xl text-white">
              <MessageCircle className="h-[18px] w-[18px]" />
            </span>
            <span className="font-semibold text-white">NexaFlow AI</span>
          </div>
          <p className="mt-4 max-w-sm text-sm leading-6 text-[#9696a3]">
            AI-powered WhatsApp sales, support, automation, and governance for
            growing businesses and agencies.
          </p>
        </div>
        <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
          <FooterColumn
            title="Product"
            links={[
              ["Inbox", "/features/inbox"],
              ["Campaigns", "/features/campaigns"],
              ["AI Agents", "/features/ai-agents"],
              ["Workflows", "/features/workflows"],
            ]}
          />
          <FooterColumn
            title="Platform"
            links={[
              ["Compliance", "/features/compliance"],
              ["Integrations", "/features/integrations"],
              ["Analytics", "/features/analytics"],
              ["Documentation", "/docs"],
            ]}
          />
          <FooterColumn
            title="Account"
            links={[
              ["Customer login", customerPortalHref("/login")],
              ["Create account", customerPortalHref("/signup")],
              ["Partner login", partnerPortalHref("/login")],
              ["API quickstart", "/docs#api"],
            ]}
          />
          <FooterColumn
            title="Company"
            links={[
              ["Contact us", "/contact-us"],
              ["Privacy policy", "/privacy-policy"],
              ["Book a demo", "/contact-us"],
              ["Support", customerPortalHref("/dashboard/support")],
            ]}
          />
        </div>
      </div>
      <div className="border-t border-[#2b2b36] px-4 py-5 text-center text-xs text-[#777783]">
        © {new Date().getFullYear()} NexaFlow AI. WhatsApp customer operations,
        designed for teams that need control.
      </div>
    </footer>
  );
}

export function MarketingPageShell({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-full bg-[#f7f7fa] text-[#17171f]">
      <MarketingHeader />
      {children}
      <MarketingFooter />
    </main>
  );
}

export function SectionHeader({
  title,
  description,
  align = "left",
}: {
  title: string;
  description?: string;
  align?: "left" | "center";
}) {
  return (
    <div className={align === "center" ? "mx-auto max-w-3xl text-center" : "max-w-3xl"}>
      <div className={align === "center" ? "mb-4 flex justify-center" : "mb-4"}>
        <span className="nx-mono inline-flex items-center gap-2 text-[10px] font-semibold text-[#5c52d6]">
          <Sparkles className="h-3.5 w-3.5" />
          Built as one operating system
        </span>
      </div>
      <h2 className="nx-display text-3xl text-[#17171f] md:text-4xl">
        {title}
      </h2>
      {description ? (
        <p className="mt-4 text-base leading-7 text-[#6c6c78] md:text-lg">
          {description}
        </p>
      ) : null}
    </div>
  );
}

export function CheckList({ items }: { items: readonly string[] }) {
  return (
    <ul className="space-y-3">
      {items.map((item) => (
        <li key={item} className="flex gap-3 text-sm leading-6 text-[#555560]">
          <CheckCircle2 className="mt-0.5 h-5 w-5 flex-none text-[#159669]" />
          <span>{item}</span>
        </li>
      ))}
    </ul>
  );
}

function FooterColumn({
  title,
  links,
}: {
  title: string;
  links: Array<[string, string]>;
}) {
  return (
    <div>
      <h3 className="text-sm font-semibold text-white">{title}</h3>
      <ul className="mt-4 space-y-3 text-sm text-slate-400">
        {links.map(([label, href]) => (
          <li key={`${label}:${href}`}>
            <Link href={href} className="hover:text-white">
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
