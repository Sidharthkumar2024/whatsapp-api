export const QUALITY: Record<string, { label: string; tone: string }> = {
  GREEN: { label: "High quality", tone: "bg-emerald-100 text-emerald-800" },
  YELLOW: { label: "Medium quality", tone: "bg-amber-100 text-amber-800" },
  RED: { label: "Low quality", tone: "bg-red-100 text-red-800" },
};

export const qualityRank = (q: string | null) => (q === "RED" ? 0 : q === "YELLOW" ? 1 : q === "GREEN" ? 3 : 2);

export const limitLabel = (tier: string | null) => {
  if (!tier) return "Limit not checked yet";
  const m = tier.toUpperCase().match(/TIER_(\d+)(K)?/);
  if (m) return `${(Number(m[1]) * (m[2] ? 1000 : 1)).toLocaleString()} new chats a day`;
  if (/UNLIMITED/i.test(tier)) return "Unlimited new chats";
  return /^\d+$/.test(tier) ? `${Number(tier).toLocaleString()} new chats a day` : tier;
};

/** A saved connection is separate from Meta's current phone and sending state. */
export function numberConnectionStatus(localStatus: string, health?: {
  status: "available" | "unavailable";
  phoneStatus?: string | null;
  messagingStatus?: string | null;
  reason?: string | null;
}) {
  if (localStatus !== "ACTIVE") return { label: "Disconnected", tone: "neutral", detail: "Disconnected from Nexadly." } as const;
  if (!health) return { label: "Not checked", tone: "neutral", detail: "Connection saved. Check the current status with Meta." } as const;
  if (health.status === "unavailable") return {
    label: "Health unavailable", tone: "warning",
    detail: health.reason === "invalid_credentials" ? "Meta access needs refreshing. Open Reconnect to continue."
      : health.reason === "missing_credentials" ? "Complete the Meta connection before checking this number."
      : "Meta status could not be checked. Try Health check again.",
  } as const;
  const phone = health.phoneStatus?.toUpperCase(), sending = health.messagingStatus?.toUpperCase();
  if (phone === "PENDING") return { label: "Pending at Meta", tone: "warning", detail: "Register this number with its six-digit PIN to finish setup. Phone verification alone does not complete it." } as const;
  if (sending === "BLOCKED") return { label: "Messaging blocked", tone: "warning", detail: "Meta reports a messaging restriction. Open health details for the account status." } as const;
  if (sending === "LIMITED") return { label: "Messaging limited", tone: "warning", detail: "Meta reports limited messaging. Check the phone and account details." } as const;
  if (phone === "CONNECTED" && sending === "AVAILABLE") return { label: "Connected", tone: "success", detail: "Meta reports this phone connected and messaging available." } as const;
  if (phone === "CONNECTED") return { label: "Connected · sending unchecked", tone: "neutral", detail: "Meta confirms the phone connection. Messaging availability is not confirmed." } as const;
  if (phone) return { label: phone.toLowerCase().replace(/_/g, " "), tone: "warning", detail: "Review the current Meta phone status before sending." } as const;
  return { label: "Phone status unknown", tone: "warning", detail: "Meta did not confirm the phone connection status." } as const;
}
