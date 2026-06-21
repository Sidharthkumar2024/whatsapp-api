"use client";

// Public Help Center article reader — unauthenticated. Fetches one published
// article by slug (which increments its view count server-side).

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { API_BASE } from "../../../../src/lib/api";

interface Reader {
  title: string;
  slug: string;
  category: string;
  content: string;
  views: number;
  publishedAt: string | null;
}

export default function HelpArticlePage() {
  const params = useParams();
  const tenantId = String(params?.tenantId ?? "");
  const slug = String(params?.slug ?? "");
  const [article, setArticle] = useState<Reader | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const res = await fetch(
          `${API_BASE}/api/v1/public/help-center/${tenantId}/articles/${slug}`,
        );
        const json = await res.json();
        if (!res.ok || !json.success) {
          throw new Error(json?.error?.message ?? "Article not found.");
        }
        setArticle(json.data);
      } catch (e) {
        setErr(e instanceof Error ? e.message : "Article not found.");
      } finally {
        setLoading(false);
      }
    })();
  }, [tenantId, slug]);

  return (
    <main className="mx-auto min-h-screen max-w-3xl px-6 py-12">
      <Link href={`/help/${tenantId}`} className="text-sm text-emerald-700 hover:underline">
        ← All articles
      </Link>

      {loading && <p className="mt-8 text-sm text-slate-500">Loading…</p>}
      {err && (
        <div className="mt-8 rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          {err}
        </div>
      )}

      {article && (
        <article className="mt-6">
          <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">
            {article.category}
          </p>
          <h1 className="mt-1 text-3xl font-semibold text-slate-950">{article.title}</h1>
          <p className="mt-2 text-xs text-slate-400">
            {article.publishedAt
              ? new Date(article.publishedAt).toLocaleDateString()
              : ""}
            {" · "}
            {article.views} {article.views === 1 ? "view" : "views"}
          </p>
          <div className="mt-6 whitespace-pre-wrap text-[15px] leading-7 text-slate-800">
            {article.content}
          </div>
        </article>
      )}
    </main>
  );
}
