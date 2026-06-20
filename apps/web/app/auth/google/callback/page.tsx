"use client";

// Google SSO landing page. The API redirects here with the freshly issued
// tokens in the URL fragment (#accessToken=...&refreshToken=...). We read
// them, persist via tokenStore, scrub the fragment, and go to the dashboard.

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { tokenStore } from "../../../../src/lib/api";

export default function GoogleCallbackPage() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const raw = window.location.hash.startsWith("#")
      ? window.location.hash.slice(1)
      : window.location.hash;
    const params = new URLSearchParams(raw);
    const accessToken = params.get("accessToken");
    const refreshToken = params.get("refreshToken");
    if (accessToken && refreshToken) {
      tokenStore.set({
        accessToken,
        refreshToken,
        expiresIn: Number(params.get("expiresIn") || 0),
      });
      // Scrub the tokens from the URL before navigating away.
      window.history.replaceState(null, "", window.location.pathname);
      router.replace("/dashboard");
    } else {
      setError("Sign-in did not complete. Please try again.");
    }
  }, [router]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
      {error ? (
        <div className="max-w-sm rounded-md border border-red-200 bg-red-50 px-4 py-3 text-center text-sm text-red-700">
          {error}{" "}
          <a href="/login" className="font-semibold underline">
            Back to sign in
          </a>
        </div>
      ) : (
        <div className="text-sm text-slate-500">Completing sign-in…</div>
      )}
    </div>
  );
}
