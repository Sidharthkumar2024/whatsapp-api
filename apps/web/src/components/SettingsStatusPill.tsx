export function SettingsStatusPill({
  enabled,
  label,
}: {
  enabled: boolean;
  label?: string;
}) {
  return (
    <span
      className={`inline-flex h-8 items-center rounded-full border px-3 text-xs font-medium ${enabled
        ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-200"
        : "border-[var(--nx-border)] bg-[var(--nx-surface-raised)] text-[var(--nx-muted)]"
      }`}
    >
      {label ?? (enabled ? "Enabled" : "Disabled")}
    </span>
  );
}
