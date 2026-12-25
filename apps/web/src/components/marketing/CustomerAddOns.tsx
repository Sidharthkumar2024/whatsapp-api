"use client";

import { BadgeCheck, Building2, PackagePlus, Smartphone, UserPlus, type LucideIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../../lib/api";
import { CUSTOMER_ADD_ON_REQUEST_PARAM, CUSTOMER_ADD_ONS_ENDPOINT, type CustomerAddOn } from "../../lib/customerAddOns";
import { customerPortalHref } from "../../lib/portalLinks";
import { formatCurrencyFromPaisa } from "./pricingCatalog";

const icons: Record<string, LucideIcon> = {
  "business-verification": Building2,
  "extra-whatsapp-number": Smartphone,
  "extra-agent-seat": UserPlus,
  "blue-tick": BadgeCheck,
};

export function CustomerAddOns({ inBilling = false, canPurchaseBlueTick = false }: { inBilling?: boolean; canPurchaseBlueTick?: boolean }) {
  const [addOns, setAddOns] = useState<CustomerAddOn[]>([]);

  useEffect(() => {
    const controller = new AbortController();
    void api.get<CustomerAddOn[]>(CUSTOMER_ADD_ONS_ENDPOINT, { auth: false, signal: controller.signal })
      .then((items) => {
        if (!controller.signal.aborted) setAddOns(items);
      })
      .catch(() => {
        // Show only prices received from the current catalog.
      });
    return () => controller.abort();
  }, []);

  const visibleAddOns = inBilling && !canPurchaseBlueTick ? addOns.filter(addOn => addOn.key !== "blue-tick") : addOns;
  if (!visibleAddOns.length) return null;
  const includesBlueTick = visibleAddOns.some(addOn => addOn.key === "blue-tick");

  return (
    <section aria-labelledby="customer-add-ons" className="mt-10 rounded-3xl border border-slate-200 bg-white p-5 sm:p-8">
      <h2 id="customer-add-ons" className="text-2xl font-bold tracking-tight text-slate-950">Paid add-ons</h2>
      <p className="mt-2 max-w-3xl text-[15px] leading-6 text-slate-600">
        {includesBlueTick
          ? "One-time prices. Blue Tick assistance includes GST. Support confirms the total for other add-ons before payment."
          : "One-time prices before GST. Support reviews your request and confirms availability and the final total before payment."}
      </p>
      <div className={`mt-6 grid gap-4 sm:grid-cols-2 ${visibleAddOns.length === 3 ? "lg:grid-cols-3" : "xl:grid-cols-4"}`}>
        {visibleAddOns.map(({ key, name, description, priceInPaisa, priceIncludesTax }) => {
          const Icon = icons[key] ?? PackagePlus;
          const blueTick = key === "blue-tick";
          const request = `/dashboard/support?${new URLSearchParams({ [CUSTOMER_ADD_ON_REQUEST_PARAM]: key })}`;
          return (
            <article key={key} className="flex min-w-0 flex-col rounded-2xl border border-slate-200 bg-slate-50 p-5">
              <span aria-hidden="true" className="grid size-11 place-items-center rounded-xl bg-[#e3f5ea] text-[#126749]"><Icon size={22} /></span>
              <h3 className="mt-4 text-[17px] font-bold leading-snug text-slate-950">{name}</h3>
              <p className="mt-1.5 flex-1 text-sm leading-6 text-slate-600">{description}</p>
              <p className="mt-4 flex flex-wrap items-baseline gap-x-2 text-slate-950">
                <strong className="text-[28px] font-bold leading-tight tracking-tight">{formatCurrencyFromPaisa(priceInPaisa)}</strong>{" "}
                <span className="text-sm font-medium text-slate-600">{priceIncludesTax ? "incl. GST" : "+ GST"}</span>
              </p>
              <a
                href={inBilling ? (blueTick ? "/dashboard/billing/blue-tick" : request) : customerPortalHref("/login?billing=1")}
                className="mt-4 inline-flex min-h-11 items-center justify-center rounded-xl border border-slate-300 bg-white px-3 text-center text-sm font-semibold text-slate-900 hover:border-[#126749] hover:bg-slate-100"
              >
                {inBilling ? (blueTick ? "View Blue Tick checkout" : `Request ${name}`)
                  : <>Sign in to {blueTick ? "buy in Billing" : "request"}{!blueTick && <span className="sr-only">{` ${name}`}</span>}</>}
              </a>
            </article>
          );
        })}
      </div>
    </section>
  );
}
