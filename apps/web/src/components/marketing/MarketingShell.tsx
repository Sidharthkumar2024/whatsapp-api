import Image from "next/image";
import Link from "next/link";
import {
  ArrowRight,
  ChevronDown,
  Menu,
  Users,
} from "lucide-react";
import { COMPANY_BRAND, LEGAL_OPERATOR, PLATFORM_SUPPORT_EMAIL, PUBLIC_BRAND } from "../../lib/brand";
import { customerPortalHref, partnerPortalHref } from "../../lib/portalLinks";
import { MarketingMenu } from "./MarketingMenu";
import { PublicBrandLockup } from "./PublicBrandLockup";

export { CheckList } from "./CheckList";

const resourceItems = [
  { label: "Help & FAQs", href: "/#faq", description: "Answers to common questions about getting started" },
  { label: "Developer docs", href: "/docs", description: "Connection guides and API documentation" },
  { label: "Cost calculator", href: "/whatsapp-cost-calculator", description: "Estimate your WhatsApp messaging charges" },
  { label: "Compare options", href: "/compare", description: "Find the right WhatsApp setup for your team" },
  { label: "Android & iPhone", href: "/mobile", description: "Set up the team inbox on your phone" },
  { label: "Partner program", href: "/partners", description: "Compare partner plans and apply" },
] as const;

const navigationLink = "rounded-xl px-3 py-2.5 transition hover:bg-[#eef4e9] hover:text-[#233c15] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#34571b]";
export const marketingSecondaryAction = "inline-flex min-h-11 max-w-full items-center justify-center gap-2 rounded-xl border border-[#d5e2cc] bg-white px-4 py-2.5 text-center text-sm font-semibold text-[#34571b] transition-colors hover:border-[#a8c495] hover:bg-[#eef4e9] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#34571b] [&>svg]:shrink-0";

const featureItems = [
  ["Shared inbox", "/features/inbox", "Route and resolve every conversation"],
  ["Broadcasts", "/features/campaigns", "Reach consented customer segments"],
  ["WhatsApp flows", "/features/workflows", "Build no-code customer journeys"],
  ["E-commerce", "/features/integrations", "Catalog, orders, payments and shipping"],
  ["Payments", "/features/integrations", "Collect and reconcile WhatsApp payments"],
  ["Drip campaigns", "/features/campaigns", "Automate timed follow-up sequences"],
  ["AI chatbot", "/features/ai-agents", "Grounded replies with human control"],
  ["AI copilot", "/features/ai-agents", "Help agents respond faster"],
  ["Reports", "/features/analytics", "Review conversations and campaign results"],
  ["QR codes", "/features/integrations", "Capture opt-ins from every surface"],
  ["Link generator", "/features/integrations", "Create trackable WhatsApp entry links"],
  ["Website widget", "/features/inbox", "Turn site visitors into inbox conversations"],
] as const;

export function MarketingHeader() {
  const loginHref = customerPortalHref("/login");
  const signupHref = customerPortalHref("/signup");
  const partnerHref = partnerPortalHref("/partner/dashboard");
  const demoHref = "/contact-us";

  return (
    <header className="sticky top-0 z-40 border-b border-[#e5e9df] bg-white/95 backdrop-blur-xl">
      <div className="mx-auto flex min-h-[4.5rem] max-w-7xl items-center justify-between gap-2 px-4 sm:px-6 lg:px-8">
        <Link href="/" className="inline-flex rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#34571b]" aria-label={`${PUBLIC_BRAND} home`}>
          <PublicBrandLockup />
        </Link>
        <nav aria-label="Main navigation" className="hidden items-center gap-1 text-sm font-semibold text-[#5f5f6b] lg:flex">
          <MarketingMenu className="group relative">
            <summary className={`${navigationLink} flex cursor-pointer list-none items-center gap-1 group-open:bg-[#eef4e9] group-open:text-[#233c15]`}>
              Product <ChevronDown aria-hidden="true" className="h-3.5 w-3.5 transition group-open:rotate-180" />
            </summary>
            <div className="absolute start-0 top-12 grid w-[560px] grid-cols-3 gap-2 rounded-2xl border border-[#e4e4eb] bg-white p-3 shadow-[0_24px_70px_rgba(31,29,73,.16)]">
              {featureItems.map(([label, href, description]) => (
                <Link key={label} href={href} className="rounded-xl p-3 hover:bg-[#f7f7fa]">
                  <span className="block text-sm font-bold text-[#17171f]">{label}</span>
                  <span className="mt-1 block text-xs font-normal leading-5 text-[#5f5f6b]">{description}</span>
                </Link>
              ))}
              <div className="col-span-3 flex flex-wrap gap-2 border-t border-[#ececf2] px-3 py-2">
                <Link href="/#product" className={marketingSecondaryAction}>Product overview</Link>
                <Link href="/industries" className={marketingSecondaryAction}>Solutions by industry</Link>
              </div>
            </div>
          </MarketingMenu>
          <Link href="/industries" className={navigationLink}>Industries</Link>
          <Link href="/pricing" className={navigationLink}>Pricing</Link>
          <MarketingMenu className="group relative">
            <summary className={`${navigationLink} flex cursor-pointer list-none items-center gap-1 group-open:bg-[#eef4e9] group-open:text-[#233c15]`}>
              Resources <ChevronDown aria-hidden="true" className="h-3.5 w-3.5 transition group-open:rotate-180" />
            </summary>
            <div className="absolute end-0 top-12 grid w-72 gap-1 rounded-2xl border border-[#e4e4eb] bg-white p-2 shadow-[0_24px_70px_rgba(31,29,73,.16)]">
              {resourceItems.map(({ label, href, description }) => (
                <Link key={href} href={href} className="rounded-xl px-3 py-2 hover:bg-[#eef4e9]">
                  <span className="block font-semibold text-[#17171f]">{label}</span>
                  <span className="block text-xs font-normal leading-5 text-[#5f5f6b]">{description}</span>
                </Link>
              ))}
            </div>
          </MarketingMenu>
          <Link href={partnerHref} prefetch={false} className={navigationLink}>Partner Portal</Link>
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
          <Link
            href={partnerHref}
            prefetch={false}
            aria-label="Partner Portal"
            className="inline-flex min-h-11 items-center whitespace-nowrap rounded-xl px-2.5 text-sm font-semibold text-[#34571b] hover:bg-[#eef4e9] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#34571b] lg:hidden"
          >
            <span className="sm:hidden">Partner</span>
            <span className="hidden sm:inline">Partner Portal</span>
          </Link>
          <a
            href={signupHref}
            className="hidden min-h-11 items-center gap-2 whitespace-nowrap rounded-xl bg-[#34571b] px-3 py-2.5 text-sm font-bold text-white transition hover:bg-[#274313] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#34571b] min-[375px]:inline-flex sm:px-4"
          >
            Start free
            <ArrowRight aria-hidden="true" className="hidden h-4 w-4 sm:block" />
          </a>
          <MarketingMenu className="group relative lg:hidden">
            <summary className="inline-flex h-11 w-11 cursor-pointer list-none items-center justify-center rounded-xl border border-[#e4e4eb] text-[#5c5c68] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#34571b]" aria-label="Site navigation">
              <Menu aria-hidden="true" className="h-5 w-5" />
            </summary>
            <nav aria-label="Mobile navigation" className="absolute end-0 top-12 max-h-[calc(100dvh-5rem)] w-[min(88vw,340px)] overflow-y-auto rounded-2xl border border-[#e4e4eb] bg-white p-3 shadow-[0_24px_70px_rgba(31,29,73,.16)]">
              {[
                { label: "Product", href: "/#product" },
                { label: "Industries", href: "/industries" },
                { label: "Pricing", href: "/pricing" },
                ...resourceItems,
                { label: "Book demo", href: demoHref },
              ].map((item) => (
                <Link key={`${item.label}-${item.href}`} href={item.href} className="block rounded-xl px-3 py-3 text-sm font-semibold text-[#555560] hover:bg-[#f7f7fa] hover:text-[#17171f]">
                  {item.label}
                </Link>
              ))}
              <div className="my-2 h-px bg-[#ececf2]" />
              <a href={loginHref} className="block rounded-xl px-3 py-3 text-sm font-semibold text-[#555560] hover:bg-[#f7f7fa]">
                Log in
              </a>
              <a href={signupHref} className="block rounded-xl px-3 py-3 text-sm font-semibold text-[#34571b] hover:bg-[#eef4e9] min-[375px]:hidden">
                Start free
              </a>
              <Link href={partnerHref} prefetch={false} className="flex items-center gap-2 rounded-xl px-3 py-3 text-sm font-semibold text-[#5147c3] hover:bg-[#eeedff]">
                <Users aria-hidden="true" className="h-4 w-4" /> Partner Portal
              </Link>
            </nav>
          </MarketingMenu>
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
          <div className="inline-flex rounded-xl bg-[#f5f8ef] px-2 py-1">
            <Image src="/brand/nexadly-wordmark.png" width={156} height={52} alt={COMPANY_BRAND} />
          </div>
          <p className="mt-4 font-semibold text-white">{PUBLIC_BRAND}</p>
          <p className="mt-2 max-w-sm text-sm leading-6 text-[#b1b1bd]">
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
              ["Android & iPhone", "/mobile"],
            ]}
          />
          <FooterColumn
            title="Resources"
            links={[
              ["Industries", "/industries"],
              ["WhatsApp cost calculator", "/whatsapp-cost-calculator"],
              ["Compare options", "/compare"],
              ["Compliance", "/features/compliance"],
              ["Integrations", "/features/integrations"],
              ["Help & FAQs", "/#faq"],
              ["Developer docs", "/docs"],
            ]}
          />
          <FooterColumn
            title="Account"
            links={[
              ["Customer login", customerPortalHref("/login")],
              ["Create account", customerPortalHref("/signup")],
              ["Partner login", partnerPortalHref("/partner/dashboard")],
              ["Account support", customerPortalHref("/dashboard/support")],
            ]}
          />
          <FooterColumn
            title="Company"
            links={[
              ["Contact us", "/contact-us"],
              ["Email support", `mailto:${PLATFORM_SUPPORT_EMAIL}`],
              ["Privacy policy", "/privacy-policy"],
              ["Partner program", "/partners"],
              ["Become a partner", "/partners#apply"],
            ]}
          />
        </div>
      </div>
      <div className="border-t border-[#2b2b36] px-4 py-5 text-center text-xs text-[#a4a4b0]">
        © {new Date().getFullYear()} {LEGAL_OPERATOR}
      </div>
    </footer>
  );
}

export function MarketingPageShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-full bg-[#f7f7fa] text-[#17171f]">
      <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:start-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-white focus:px-4 focus:py-3 focus:font-semibold">
        Skip to content
      </a>
      <MarketingHeader />
      <main id="main-content" tabIndex={-1}>{children}</main>
      <MarketingFooter />
    </div>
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
