"use client";

// Public Help Center portal — unauthenticated reader. Lists a tenant's
// published articles grouped by category. Tenant id comes from the path.

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { API_BASE } from "../../../src/lib/api";

interface Summary {
  title: string;
  slug: string;
  category: string;
  excerpt: string | null;
  publishedAt: string | null;
}

export default function HelpPortalPage() {
  const params = useParams();
  const tenantId = String(params?.tenantId ?? "");
  const [groups, setGroups] = useState<Array<{ category: string; articles: Summary[] }>>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const res = await fetch(`${API_BASE}/api/v1/public/help-center/${tenantId}/articles`);
        const json = await res.json();
        if (!res.ok || !json.success) {
          throw new Error(json?.error?.message ?? "Unable to load articles.");
        }
        const list: Summary[] = json.data;
        const order: string[] = [];
        const map = new Map<string, Summary[]>();
        for (const a of list) {
          if (!map.has(a.category)) {
            map.set(a.category, []);
            order.push(a.category);
          }
          map.get(a.category)!.push(a);
        }
        setGroups(order.map((category) => ({ category, articles: map.get(category)! })));
      } catch (e) {
        setErr(e instanceof Error ? e.message : "Unable to load articles.");
      } finally {
        setLoading(false);
      }
    })();
  }, [tenantId]);

  return (
    <main className="mx-auto min-h-screen max-w-3xl px-6 py-12">
      <header className="mb-10 text-center">
        <h1 className="text-3xl font-semibold text-slate-950">Help Center</h1>
        <p className="mt-2 text-sm text-slate-500">How can we help you today?</p>
      </header>

      {loading && <p className="text-center text-sm text-slate-500">Loading…</p>}
      {err && (
        <div className="rounded-md border border-red-200 bg-red-50 p-4 text-center text-sm text-red-700">
          {err}
        </div>
      )}

      {!loading && !err && groups.length === 0 && (
        <p className="text-center text-sm text-slate-500">No articles published yet.</p>
      )}

      <div className="space-y-8">
        {groups.map((g) => (
          <section key={g.category}>
            <h2 className="mb-3 text-xs font-semibold uppercase tracking-wide text-emerald-700">
              {g.category}
            </h2>
            <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
              {g.articles.map((a) => (
                <li key={a.slug}>
                  <Link
                    href={`/help/${tenantId}/${a.slug}`}
                    className="block px-4 py-3 hover:bg-slate-50"
                  >
                    <div className="font-medium text-slate-900">{a.title}</div>
                    {a.excerpt && <div className="text-sm text-slate-500">{a.excerpt}</div>}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </main>
  );
}
