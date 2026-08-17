import Link from "next/link";
import { notFound } from "next/navigation";

// Exact design comps live as static files under /public/designs, served with
// their own DCLogic runtime. This route embeds them full-bleed so the designs
// are reachable as first-class in-app URLs (/preview/<slug>) without altering
// or re-implementing them.
const DESIGNS: Record<string, string> = {
  "partner-portal": "Partner Portal",
  superadmin: "SuperAdmin",
  "agent-portal": "Agent Portal",
  "business-panel-reskin": "Business Panel (reskin)",
  "start-screens": "Start Screens",
};

export function generateStaticParams() {
  return Object.keys(DESIGNS).map((slug) => ({ slug }));
}

export default async function DesignPreview({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const title = DESIGNS[slug];
  if (!title) notFound();

  return (
    <div style={{ position: "fixed", inset: 0, display: "flex", flexDirection: "column", background: "#16141f" }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 12,
          padding: "8px 14px",
          borderBottom: "1px solid #2c2839",
          fontFamily: "Geist, system-ui, sans-serif",
          color: "#edecf4",
          fontSize: 13,
        }}
      >
        <Link href="/preview" style={{ color: "#7dd8a0", textDecoration: "none" }}>
          ← All designs
        </Link>
        <span style={{ color: "#6b6880" }}>/</span>
        <span style={{ fontWeight: 500 }}>{title}</span>
        <a
          href={`/designs/${slug}.html`}
          target="_blank"
          rel="noopener noreferrer"
          style={{ marginLeft: "auto", color: "#6b6880", textDecoration: "none", fontFamily: "'Geist Mono', monospace", fontSize: 12 }}
        >
          open standalone ↗
        </a>
      </div>
      <iframe
        src={`/designs/${slug}.html`}
        title={title}
        style={{ flex: 1, width: "100%", border: "none", background: "#16141f" }}
      />
    </div>
  );
}
