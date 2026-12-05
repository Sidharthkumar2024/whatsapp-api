import Link from "next/link";
import { CreditCard, Package, ShoppingBag, Store } from "lucide-react";

const sections = [
  { id: "stores", href: "/commerce/stores", label: "Stores", icon: Store },
  { id: "orders", href: "/commerce/orders", label: "Orders", icon: Package },
  { id: "catalog", href: "/commerce", label: "Meta Catalog", icon: ShoppingBag },
  { id: "payments", href: "/commerce/payments", label: "Payments", icon: CreditCard },
] as const;

export function CommerceTabs({ current }: { current: (typeof sections)[number]["id"] }) {
  return (
    <nav aria-label="Commerce sections" className="mb-5 grid w-full grid-cols-2 gap-1 rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-1 sm:flex sm:w-fit">
      {sections.map(({ id, href, label, icon: Icon }) => (
        <Link
          key={id}
          href={href}
          aria-current={current === id ? "page" : undefined}
          className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border px-2 text-center text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ag-green-strong)] sm:px-4 ${
            current === id
              ? "border-[var(--nx-control-selected-border)] bg-[var(--nx-control-selected)] text-[var(--ag-green-strong)]"
              : "border-transparent text-[var(--nx-muted)] hover:bg-[var(--nx-surface-raised)] hover:text-[var(--nx-text)] active:bg-[var(--nx-control-selected)] active:text-[var(--ag-green-strong)]"
          }`}
        >
          <Icon size={16} aria-hidden="true" className="hidden shrink-0 sm:block" />
          {label}
        </Link>
      ))}
    </nav>
  );
}
