import { readBillingIntentFromSearchParams } from "../../../src/lib/billingIntent";
import { SignupForm } from "./SignupForm";

export default async function SignupPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const resolvedSearchParams = await searchParams;
  return (
    <SignupForm
      billingIntent={readBillingIntentFromSearchParams(resolvedSearchParams)}
    />
  );
}
