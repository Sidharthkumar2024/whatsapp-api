import Link from "next/link";

const GROUPS: { group: string; items: { slug: string; name: string }[] }[] = [
  {
    group: "Portals",
    items: [
      { slug: "partner-portal", name: "Partner Portal" },
      { slug: "superadmin", name: "SuperAdmin" },
      { slug: "agent-portal", name: "Agent Portal" },
    ],
  },
  {
    group: "Other",
    items: [
      { slug: "business-panel-reskin", name: "Business Panel (reskin)" },
      { slug: "start-screens", name: "Start Screens" },
    ],
  },
];

export default function PreviewIndex() {
  return (
    <div style={{ minHeight: "100vh", background: "#16141f", color: "#edecf4", fontFamily: "Geist, system-ui, sans-serif" }}>
      <div style={{ maxWidth: 720, margin: "0 auto", padding: "64px 24px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 8 }}>
          <div
            style={{
              width: 34,
              height: 34,
              borderRadius: 10,
              background: "#7dd8a0",
              color: "#16141f",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontFamily: "Newsreader, serif",
              fontSize: 19,
              fontWeight: 600,
            }}
          >
            a
          </div>
          <h1 style={{ fontFamily: "Newsreader, serif", fontWeight: 500, fontSize: 26, margin: 0 }}>NexaFlow</h1>
        </div>
        <p style={{ color: "#9894a8", fontSize: 14, margin: "4px 0 40px 46px" }}>
          Design reference — exact copies of the source comps, rendered with their runtime.
        </p>

        {GROUPS.map(({ group, items }) => (
          <div key={group}>
            <div
              style={{
                color: "#6b6880",
                fontSize: 11,
                letterSpacing: "0.08em",
                textTransform: "uppercase",
                margin: "28px 0 10px",
              }}
            >
              {group}
            </div>
            {items.map(({ slug, name }) => (
              <Link
                key={slug}
                href={`/preview/${slug}`}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  padding: "16px 18px",
                  background: "#1d1a29",
                  border: "1px solid #2c2839",
                  borderRadius: 12,
                  marginBottom: 10,
                  textDecoration: "none",
                  color: "#edecf4",
                }}
              >
                <span style={{ fontSize: 15, fontWeight: 500 }}>{name}</span>
                <span style={{ color: "#6b6880", fontFamily: "'Geist Mono', monospace", fontSize: 12 }}>
                  /preview/{slug} <span style={{ color: "#7dd8a0" }}>→</span>
                </span>
              </Link>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
