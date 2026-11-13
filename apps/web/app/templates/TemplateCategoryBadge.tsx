const categoryStyles = {
  MARKETING: "bg-violet-50 text-violet-800 dark:text-violet-200",
  UTILITY: "bg-emerald-50 text-emerald-800",
  AUTHENTICATION: "bg-amber-50 text-amber-800",
} as const;

const categoryLabels = { MARKETING: "Marketing", UTILITY: "Utility", AUTHENTICATION: "Authentication" } as const;

export function TemplateCategoryBadge({ category }: { category: string }) {
  const key = category as keyof typeof categoryLabels;
  return <span className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium ${categoryStyles[key] ?? "bg-slate-100 text-slate-700"}`}>
    {categoryLabels[key] ?? category}
  </span>;
}
