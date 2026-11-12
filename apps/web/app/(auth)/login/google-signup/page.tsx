"use client";

import { useEffect, useRef, useState } from "react";
import { billingIntentHref, readBillingIntentFromWindow } from "../../../../src/lib/billingIntent";
import { beginGoogleBrowserFlow, getGoogleSignupAvailability, googleSignupBillingIntent } from "../../../../src/lib/googleLogin";
import { signupHref } from "../../../../src/lib/platformOrigins";

export default function GoogleSignupBridge() {
  const started = useRef(false);
  const [error, setError] = useState<{ message: string; backHref: string } | null>(null);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const intent = googleSignupBillingIntent(readBillingIntentFromWindow());
    void (async () => {
      const availability = await getGoogleSignupAvailability("login");
      if (!availability) throw new Error("Google signup is currently unavailable.");
      const challenge = await beginGoogleBrowserFlow("signup", intent);
      const url = new URL(`${availability.startUrl}/signup/start`);
      url.searchParams.set("challenge", challenge);
      window.location.replace(url.href);
    })().catch((err: unknown) => {
      setError({
        message: err instanceof Error ? err.message : "Google signup could not start.",
        backHref: signupHref(billingIntentHref("/signup", intent)),
      });
    });
  }, []);

  return (
    <>
      <h1 className="text-xl font-semibold">Create account with Google</h1>
      {error ? (
        <div role="alert" className="mt-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {error.message}{" "}
          <a href={error.backHref} className="font-semibold underline">Back to create account</a>
        </div>
      ) : (
        <p role="status" className="mt-2 text-sm text-slate-600">Opening Google…</p>
      )}
    </>
  );
}
