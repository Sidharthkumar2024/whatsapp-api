import type { Metadata } from "next";
import { readBillingIntentFromSearchParams } from "../../../src/lib/billingIntent";
import { LoginForm } from "./LoginForm";

export const metadata: Metadata = { title: "Log in" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const resolvedSearchParams = await searchParams;
  return (
    <LoginForm
      billingIntent={readBillingIntentFromSearchParams(resolvedSearchParams)}
      inboxRequested={resolvedSearchParams.continue === "inbox"}
    />
  );
}
