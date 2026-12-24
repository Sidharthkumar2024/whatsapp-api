"use client";

import { CheckCircle2, Minus } from "lucide-react";
import { usePublicPricingCatalog } from "./PublicPricingCatalog";
import {
  billingLabel,
  formatConnectedNumberLimit,
  formatCurrencyFromPaisa,
  formatPlanNumber,
  isCustomPlan,
  type PublicPlan,
} from "./pricingCatalog";

type ComparisonRow =
  | {
      label: string;
      kind: "text";
      value: (plan: PublicPlan) => string;
    }
  | {
      label: string;
      kind: "boolean";
      value: (plan: PublicPlan) => boolean;
    };

const rows: ComparisonRow[] = [
  {
    label: "Price",
    kind: "text",
    value: (plan) => {
      const price = formatCurrencyFromPaisa(plan.priceInPaisa);
      if (isCustomPlan(plan)) return `${price}+ starting`;
      return `${price} / ${billingLabel(plan.billingCycle)}`;
    },
  },
  {
    label: "WhatsApp usage",
    kind: "text",
    value: () => "Billed separately based on your WhatsApp connection",
  },
  {
    label: "Connected WhatsApp numbers",
    kind: "text",
    value: (plan) => formatConnectedNumberLimit(plan.connectedNumberLimit),
  },
  {
    label: "Contacts",
    kind: "text",
    value: (plan) => formatPlanNumber(plan.contactLimit),
  },
  {
    label: "Agent seats",
    kind: "text",
    value: (plan) => formatPlanNumber(plan.agentLimit),
  },
  {
    label: "Campaign limit",
    kind: "text",
    value: (plan) => formatPlanNumber(plan.campaignLimit),
  },
  {
    label: "Vani AI assistant",
    kind: "text",
    value: () => "Voice and text",
  },
  {
    label: "Instagram, Messenger and website chat",
    kind: "text",
    value: (plan) => plan.features.find((feature) => feature.endsWith("in the same inbox"))?.replace(" in the same inbox", "") ?? "Not included",
  },
  {
    label: "Chatbot and workflow automation",
    kind: "boolean",
    value: (plan) => plan.chatbotEnabled,
  },
  {
    label: "AI creative studio",
    kind: "boolean",
    value: (plan) => plan.creativeStudioEnabled,
  },
  {
    label: "Ads integrations",
    kind: "boolean",
    value: (plan) => plan.adsIntegrationEnabled,
  },
  {
    label: "API and developer access",
    kind: "boolean",
    value: (plan) => plan.apiAccessEnabled,
  },
];

export function PricingComparison() {
  const { plans, status } = usePublicPricingCatalog();
  const visiblePlans = plans.filter(({ name }) => ["STARTER", "SOLO", "GROWTH", "PRO", "PRO_PLUS"].includes(name));

  return (
    <div aria-busy={status === "loading"}>
      <div role="region" aria-label="Plan comparison" tabIndex={0} className="relative overflow-x-auto rounded-lg border border-slate-200 bg-white shadow-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#34571b]">
        <table className={visiblePlans.length > 1 ? "w-full min-w-[860px] table-fixed text-sm" : "w-full min-w-[280px] table-fixed text-sm"}>
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-left text-slate-700">
              <th scope="col" className="w-1/3 max-w-56 px-4 py-3 font-semibold">Capability</th>
              {visiblePlans.map((plan) => (
                <th key={plan.id} scope="col" className="px-4 py-3 text-center font-semibold">
                  <div className="truncate">{plan.displayName}</div>
                  <div className="mt-1 text-xs font-medium text-slate-500">
                    {isCustomPlan(plan)
                      ? `${formatCurrencyFromPaisa(plan.priceInPaisa)}+`
                      : `${formatCurrencyFromPaisa(plan.priceInPaisa)} / ${billingLabel(
                          plan.billingCycle,
                        )}`}
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.label} className="border-b border-slate-100 last:border-b-0">
                <th scope="row" className="px-4 py-4 text-left font-medium text-slate-800">
                  {row.label}
                </th>
                {visiblePlans.map((plan) => (
                  <td key={`${plan.id}-${row.label}`} className="px-4 py-4 text-center">
                    {row.kind === "boolean" ? (
                      <PlanMark value={row.value(plan)} />
                    ) : (
                      <span className="font-medium text-slate-700">
                        {row.value(plan)}
                      </span>
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function PlanMark({ value }: { value: boolean }) {
  return (
    <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-slate-50">
      <span className="sr-only">{value ? "Included" : "Unavailable"}</span>
      {value ? (
        <CheckCircle2 aria-hidden="true" className="h-5 w-5 text-[#34571b]" />
      ) : (
        <Minus aria-hidden="true" className="h-5 w-5 text-slate-500" />
      )}
    </span>
  );
}
