import type { Metadata } from "next";
import { headers } from "next/headers";
import { billingIntentHref, readBillingIntentFromSearchParams } from "../../../src/lib/billingIntent";
import { loginHref, whatsappHref } from "../../../src/lib/platformOrigins";
import { SignupForm } from "./SignupForm";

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
    <SignupForm
      billingIntent={billingIntent}
      signInHref={loginHref(billingIntentHref("/login", billingIntent), origin)}
      pricingHref={whatsappHref("/pricing", origin)}
    />
  );
}
