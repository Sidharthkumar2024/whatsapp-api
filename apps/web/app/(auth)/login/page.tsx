import { readBillingIntentFromSearchParams } from "../../../src/lib/billingIntent";
import { LoginForm } from "./LoginForm";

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
