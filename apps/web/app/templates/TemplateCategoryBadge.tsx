const categoryStyles = {
  MARKETING: "bg-[var(--nx-brand-soft)] text-[#5b21b6] [[data-portal-appearance=dark]_&]:text-[#ddd6fe]",
  UTILITY: "bg-[var(--nx-live-soft)] text-[#126248]",
  AUTHENTICATION: "bg-[var(--nx-warning-soft)] text-amber-800",
} as const;

const categoryLabels = { MARKETING: "Marketing", UTILITY: "Utility", AUTHENTICATION: "Authentication" } as const;

export function TemplateCategoryBadge({ category }: { category: string }) {
  const key = category as keyof typeof categoryLabels;
  return <span className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium ${categoryStyles[key] ?? "bg-[var(--nx-surface-raised)] text-[var(--nx-text)]"}`}>
    {categoryLabels[key] ?? category}
  </span>;
}
