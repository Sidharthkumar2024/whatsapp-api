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
