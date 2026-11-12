"use client";

// On a partner's custom domain, the sign-in and sign-up pages show the
// partner's brand, and a "service paused" page while the domain is asleep.
// On the platform's own hosts the lookup finds nothing and the page renders
// as usual. The API enforces the same rule; this page only explains it.

import { useEffect, useState, type ReactNode } from "react";
import { Mail, MessageCircle, Phone } from "lucide-react";
import { API_BASE } from "../lib/api";

interface Brand {
  name: string; logoUrl: string | null; logoDarkUrl: string | null; loginTitle: string | null; loginSubtitle: string | null;
  supportEmail: string | null; supportPhone: string | null; supportWhatsapp: string | null; termsUrl: string | null; privacyUrl: string | null;
}
type Status = { found: false } | { found: true; asleep: boolean; signupsOpen: boolean; brand: Brand };

const safeUrl = (u: string | null) => (u && /^https?:\/\//i.test(u) ? u : null);
const digits = (p: string) => p.replace(/[^0-9+]/g, "");

function Contacts({ brand }: { brand: Brand }) {
  const items = [
    brand.supportEmail && { href: `mailto:${brand.supportEmail}`, label: brand.supportEmail, Icon: Mail },
    brand.supportPhone && { href: `tel:${digits(brand.supportPhone)}`, label: brand.supportPhone, Icon: Phone },
    brand.supportWhatsapp && { href: `https://wa.me/${digits(brand.supportWhatsapp).replace(/^\+/, "")}`, label: `WhatsApp ${brand.supportWhatsapp}`, Icon: MessageCircle },
  ].filter(Boolean) as Array<{ href: string; label: string; Icon: typeof Mail }>;
  if (!items.length) return null;
  return (
    <ul className="mt-4 space-y-2">
      {items.map(({ href, label, Icon }) => (
        <li key={href}>
          <a href={href} className="inline-flex items-center gap-2 text-sm font-semibold text-emerald-700 underline-offset-2 hover:underline">
            <Icon aria-hidden="true" className="h-4 w-4" /> {label}
          </a>
        </li>
      ))}
    </ul>
  );
}

function Legal({ brand }: { brand: Brand }) {
  const terms = safeUrl(brand.termsUrl);
  const privacy = safeUrl(brand.privacyUrl);
  if (!terms && !privacy) return null;
  return (
    <p className="mt-6 flex justify-center gap-4 text-xs text-slate-500">
      {terms && <a href={terms} target="_blank" rel="noreferrer" className="hover:underline">Terms</a>}
      {privacy && <a href={privacy} target="_blank" rel="noreferrer" className="hover:underline">Privacy</a>}
    </p>
  );
}

export function PartnerPortalGate({ children, mode }: { children: ReactNode; mode: "signin" | "signup" }) {
  const [status, setStatus] = useState<Status | null>(null);

  useEffect(() => {
    let active = true;
    fetch(`${API_BASE}/api/v1/public/portal-status?host=${encodeURIComponent(window.location.hostname)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((body) => { if (active && body?.data) setStatus(body.data as Status); })
      .catch(() => undefined);
    return () => { active = false; };
  }, []);

  if (!status?.found) return <>{children}</>;
  const { brand } = status;
  const logo = safeUrl(brand.logoUrl);

  if (status.asleep || (mode === "signup" && !status.signupsOpen)) {
    return (
      <section role="status" aria-labelledby="paused-heading" className="mx-auto w-full max-w-md text-slate-800">
        {logo && <img src={logo} alt="" className="mb-4 h-10 w-auto" />}
        <h1 id="paused-heading" className="text-xl font-semibold text-slate-950">
          {status.asleep ? `${brand.name} has paused this service` : `Sign-ups are closed for now`}
        </h1>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          {status.asleep
            ? "You can't sign in here for now. Your WhatsApp numbers, chatbots, campaigns and reminders are still running. Contact us to get access back."
            : `${brand.name} isn't taking new sign-ups at the moment. Contact us and we'll help you get started.`}
        </p>
        <Contacts brand={brand} />
        <Legal brand={brand} />
      </section>
    );
  }

  return (
    <>
      {(logo || brand.loginTitle || brand.loginSubtitle) && (
        <header className="mx-auto mb-4 w-full max-w-md text-center">
          {logo && <img src={logo} alt={brand.name} className="mx-auto mb-3 h-10 w-auto" />}
          {brand.loginTitle && <p className="text-lg font-semibold text-slate-950">{brand.loginTitle}</p>}
          {brand.loginSubtitle && <p className="mt-1 text-sm text-slate-600">{brand.loginSubtitle}</p>}
        </header>
      )}
      {children}
      <Legal brand={brand} />
    </>
  );
}
