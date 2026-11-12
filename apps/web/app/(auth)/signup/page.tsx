import type { Metadata } from "next";
import { headers } from "next/headers";
import { readBillingIntentFromSearchParams } from "../../../src/lib/billingIntent";
import { loginHref, whatsappHref } from "../../../src/lib/platformOrigins";
import { SignupForm } from "./SignupForm";
import { PartnerPortalGate } from "../../../src/components/PartnerPortalGate";

export const metadata: Metadata = { title: "Create an account" };

export default async function SignupPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [resolvedSearchParams, requestHeaders] = await Promise.all([searchParams, headers()]);
  const billingIntent = readBillingIntentFromSearchParams(resolvedSearchParams);
  const host = requestHeaders.get("host");
  const origin = host ? `https://${host}` : "";
  return (
    <PartnerPortalGate mode="signup">
    <SignupForm
      billingIntent={billingIntent}
      signInHref={loginHref("/login", origin)}
      pricingHref={whatsappHref("/pricing", origin)}
      googleErrorCode={typeof resolvedSearchParams.error === "string" ? resolvedSearchParams.error : undefined}
    />
    </PartnerPortalGate>
  );
}
