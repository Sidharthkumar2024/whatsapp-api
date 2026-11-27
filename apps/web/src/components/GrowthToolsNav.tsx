import Link from "next/link";

const destinations = [
  { href: "/chat-widgets", label: "Website chat widget" },
  { href: "/qr-codes", label: "Click-to-chat link & QR" },
] as const;

export function GrowthToolsNav({ active }: { active: (typeof destinations)[number]["href"] }) {
  return (
    <nav aria-label="Growth tools" className="mb-6 flex flex-wrap gap-2 border-b border-[var(--nx-border)] pb-3">
      {destinations.map(({ href, label }) => (
        <Link
          key={href}
          href={href}
          aria-current={active === href ? "page" : undefined}
          className={`nx-workspace-button min-h-10 ${active === href ? "nx-workspace-button-primary" : ""}`}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
