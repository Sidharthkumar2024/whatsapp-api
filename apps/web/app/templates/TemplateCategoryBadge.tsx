const categoryStyles = {
  MARKETING: "bg-[var(--nx-brand-soft)] text-[rgb(91,33,182)] [[data-portal-appearance=dark]_&]:text-[rgb(221,214,254)]",
  UTILITY: "bg-[var(--nx-live-soft)] text-[rgb(18,98,72)] [[data-portal-appearance=dark]_&]:text-[rgb(167,243,208)]",
  AUTHENTICATION: "bg-[var(--nx-warning-soft)] text-[rgb(146,64,14)] [[data-portal-appearance=dark]_&]:text-[rgb(252,211,77)]",
} as const;

const categoryLabels = { MARKETING: "Marketing", UTILITY: "Utility", AUTHENTICATION: "Authentication" } as const;

export function TemplateCategoryBadge({ category }: { category: string }) {
  const key = category as keyof typeof categoryLabels;
  return <span className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium ${categoryStyles[key] ?? "bg-[var(--nx-surface-raised)] text-[var(--nx-text)]"}`}>
    {categoryLabels[key] ?? category}
  </span>;
}
