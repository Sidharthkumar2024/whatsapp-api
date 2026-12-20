"use client";

import Script from "next/script";
import { useState } from "react";
import { MessageCircle } from "lucide-react";
import { resolveApiBase } from "../../lib/apiBase";

export function PublicLiveChat() {
  const [failed, setFailed] = useState(false);
  const tenant = process.env.NEXT_PUBLIC_SUPPORT_WEBCHAT_TENANT_ID?.trim();
  if (!tenant || failed) return (
    <a href="/contact-us" className="fixed bottom-5 end-5 z-40 inline-flex min-h-12 items-center gap-2 rounded-full bg-white px-5 py-3 font-semibold text-[#34571b] shadow-lg focus-visible:outline-2 focus-visible:outline-offset-4" style={{ bottom: "max(20px, env(safe-area-inset-bottom))" }}>
      <MessageCircle aria-hidden="true" className="size-5" />Contact support
    </a>
  );
  return <Script id="nexaflow-public-live-chat" src={`${resolveApiBase()}/api/v1/public/webchat/${encodeURIComponent(tenant)}/widget.js`} strategy="afterInteractive" onError={() => setFailed(true)} />;
}
