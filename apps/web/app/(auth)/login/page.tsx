import type { Metadata } from "next";
import { headers } from "next/headers";
import { billingIntentHref, readBillingIntentFromSearchParams } from "../../../src/lib/billingIntent";
import { signupHref, whatsappHref } from "../../../src/lib/platformOrigins";
import { LoginForm } from "./LoginForm";
import { PartnerPortalGate } from "../../../src/components/PartnerPortalGate";

export const metadata: Metadata = { title: "Log in" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [resolvedSearchParams, requestHeaders] = await Promise.all([searchParams, headers()]);
  const host = requestHeaders.get("host");
  const origin = host ? `https://${host}` : "";
  const partnerPortal = resolvedSearchParams.portal === "reseller" || resolvedSearchParams.portal === "partner"
    ? resolvedSearchParams.portal : undefined;
  const billingIntent = readBillingIntentFromSearchParams(partnerPortal ? {} : resolvedSearchParams);
  const createAccountHref = partnerPortal
    ? whatsappHref(partnerPortal === "reseller" ? "/partners/reseller" : "/partners#partner-account", origin)
    : signupHref(billingIntentHref("/signup", billingIntent), origin);
  return (
    <PartnerPortalGate mode="signin">
      <LoginForm
        billingIntent={billingIntent}
        createAccountHref={createAccountHref}
        inboxRequested={!partnerPortal && resolvedSearchParams.continue === "inbox"}
        partnerPortal={partnerPortal}
      />
    </PartnerPortalGate>
  );
}
