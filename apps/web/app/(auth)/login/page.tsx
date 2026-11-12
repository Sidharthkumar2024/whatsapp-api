import type { Metadata } from "next";
import { headers } from "next/headers";
import { billingIntentHref, readBillingIntentFromSearchParams } from "../../../src/lib/billingIntent";
import { signupHref } from "../../../src/lib/platformOrigins";
import { LoginForm } from "./LoginForm";
import { PartnerPortalGate } from "../../../src/components/PartnerPortalGate";

export const metadata: Metadata = { title: "Log in" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [resolvedSearchParams, requestHeaders] = await Promise.all([searchParams, headers()]);
  const billingIntent = readBillingIntentFromSearchParams(resolvedSearchParams);
  const host = requestHeaders.get("host");
  return (
    <PartnerPortalGate mode="signin">
    <LoginForm
      billingIntent={billingIntent}
      createAccountHref={signupHref(billingIntentHref("/signup", billingIntent), host ? `https://${host}` : "")}
      inboxRequested={resolvedSearchParams.continue === "inbox"}
    />
    </PartnerPortalGate>
  );
}
