import Link from "next/link";

const sections = [
  { id: "orders", href: "/commerce/orders", label: "Orders" },
  { id: "catalog", href: "/commerce", label: "Meta Catalog" },
  { id: "payments", href: "/commerce/payments", label: "Payments" },
] as const;

export function CommerceTabs({ current }: { current: (typeof sections)[number]["id"] }) {
  return (
    <nav aria-label="Commerce sections" className="mb-5 flex w-fit flex-wrap gap-1 rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-1">
      {sections.map(({ id, href, label }) => (
        <Link
          key={id}
          href={href}
          aria-current={current === id ? "page" : undefined}
          className={`inline-flex min-h-9 items-center rounded-xl border px-4 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ag-green-strong)] ${
            current === id
              ? "border-[var(--nx-control-selected-border)] bg-[var(--nx-control-selected)] text-[var(--ag-green-strong)]"
              : "border-transparent text-[var(--nx-muted)] hover:bg-[var(--nx-surface-raised)] hover:text-[var(--nx-text)] active:bg-[var(--nx-control-selected)] active:text-[var(--ag-green-strong)]"
          }`}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
