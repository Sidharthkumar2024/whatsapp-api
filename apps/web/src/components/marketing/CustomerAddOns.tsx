"use client";

import { useEffect, useState } from "react";
import { api } from "../../lib/api";
import { CUSTOMER_ADD_ON_REQUEST_PARAM, CUSTOMER_ADD_ONS_ENDPOINT, type CustomerAddOn } from "../../lib/customerAddOns";
import { customerPortalHref } from "../../lib/portalLinks";
import { formatCurrencyFromPaisa } from "./pricingCatalog";

export function CustomerAddOns({ inBilling = false }: { inBilling?: boolean }) {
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

  if (!addOns.length) return null;

  return (
    <section aria-labelledby="customer-add-ons" className="mt-8 rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
      <h2 id="customer-add-ons" className="text-xl font-semibold text-slate-950">Paid add-ons</h2>
      <p className="mt-1 text-sm leading-6 text-slate-600">
        One-time prices before GST. Support reviews your request and confirms availability and the final total before payment.
      </p>
      <div className="mt-4 grid gap-3 md:grid-cols-3">
        {addOns.map(({ key, name, description, priceInPaisa }) => (
          <article key={key} className="flex flex-col rounded-lg border border-slate-200 bg-slate-50 p-4">
            <h3 className="font-semibold text-slate-950">{name}</h3>
            <p className="mt-1 flex-1 text-sm leading-6 text-slate-600">{description}</p>
            <p className="mt-3 text-lg font-semibold text-slate-950">
              {formatCurrencyFromPaisa(priceInPaisa)} <span className="text-sm font-medium text-slate-600">+ GST</span>
            </p>
            {inBilling && (
              <a
                href={`/dashboard/support?${new URLSearchParams({ [CUSTOMER_ADD_ON_REQUEST_PARAM]: key })}`}
                className="mt-3 inline-flex min-h-10 items-center justify-center rounded-md border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-800 hover:bg-slate-100"
              >
                Request {name}
              </a>
            )}
          </article>
        ))}
      </div>
      {!inBilling && (
        <a
          href={customerPortalHref("/login?billing=1")}
          className="mt-4 inline-flex min-h-10 items-center rounded-md border border-slate-300 px-3 text-sm font-semibold text-slate-800 hover:bg-slate-50"
        >
          Sign in to request an add-on
        </a>
      )}
    </section>
  );
}
