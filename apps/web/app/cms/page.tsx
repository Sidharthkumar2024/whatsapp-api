"use client";

// NexaFlow — CMS Manager (planning PDF §4). SUPER_ADMIN-curated site content
// (pages, blogs, FAQs, testimonials, legal, SEO meta). Backed by module 7:
// /api/v1/admin/cms. Public surface reads published rows at /api/v1/public/cms.

import { FormEvent, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { DashboardShell } from "../../src/components/DashboardShell";
import { useAuth } from "../../src/hooks/useAuth";
import { canEditPlatformOperations, platformActorUiKey } from "../../src/lib/platformNavigation";
import { useScopedUiSession } from "../../src/hooks/useScopedUiSession";
import { api, ApiClientError } from "../../src/lib/api";
import { CustomerToolAvailabilityEditor } from "../../src/components/CustomerToolAvailabilityEditor";
import { CUSTOMER_TOOL_POLICY_SLUG, isCustomerToolPolicySlug } from "../../src/lib/customerToolPresentation";

const TYPES = ["PAGE", "BLOG", "FAQ", "TESTIMONIAL", "LEGAL", "SEO_META"] as const;
const STATUSES = ["DRAFT", "PUBLISHED", "ARCHIVED"] as const;

interface Content {
  id: string;
  type: string;
  slug: string;
  locale: string;
  title: string;
  excerpt: string | null;
  body: string | null;
  metaTitle: string | null;
  metaDescription: string | null;
  status: "DRAFT" | "PUBLISHED" | "ARCHIVED";
  sortOrder: number;
}

const STATUS_STYLES: Record<string, string> = {
  DRAFT: "bg-amber-50 text-amber-700 border-amber-200",
  PUBLISHED: "bg-emerald-50 text-emerald-700 border-emerald-200",
  ARCHIVED: "bg-slate-100 text-slate-600 border-slate-200",
};

export default function CmsPage() {
  const auth = useAuth({ required: true, roles: ["SUPER_ADMIN"] });
  if (auth.loading || !auth.user) return <p role="status" className="p-8 text-sm">Loading…</p>;
  return <CmsPageWorkspace key={platformActorUiKey(auth.user, auth.access?.permissions)} auth={auth} />;
}

function CmsPageWorkspace({ auth }: { auth: ReturnType<typeof useAuth> }) {
  const { user, features, loading, signOut } = auth;
  const { isCurrent, invalidated } = useScopedUiSession();
  const canWrite = Boolean(user && canEditPlatformOperations(user.platformRole));
  const [readReady, setReadReady] = useState(false);
  const canMutate = canWrite && readReady;
  const [creating, setCreating] = useState(false);
  const createInFlight = useRef(false);
  const readVersion = useRef(0);

  const [items, setItems] = useState<Content[]>([]);
  const [typeFilter, setTypeFilter] = useState<string>("");
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);

  const [type, setType] = useState<string>("PAGE");
  const [title, setTitle] = useState("");
  const [slug, setSlug] = useState("");
  const [locale, setLocale] = useState("en");
  const [excerpt, setExcerpt] = useState("");
  const [bodyText, setBodyText] = useState("");
  const [sortOrder, setSortOrder] = useState("0");
  const [metaTitle, setMetaTitle] = useState("");
  const [metaDescription, setMetaDescription] = useState("");

  function resetEditor() {
    setEditingId(null);
    setType("PAGE");
    setTitle("");
    setSlug("");
    setLocale("en");
    setExcerpt("");
    setBodyText("");
    setSortOrder("0");
    setMetaTitle("");
    setMetaDescription("");
  }

  function edit(content: Content) {
    setEditingId(content.id);
    setType(content.type);
    setTitle(content.title);
    setSlug(content.slug);
    setLocale(content.locale);
    setExcerpt(content.excerpt ?? "");
    setBodyText(content.body ?? "");
    setSortOrder(String(content.sortOrder));
    setMetaTitle(content.metaTitle ?? "");
    setMetaDescription(content.metaDescription ?? "");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function prefillPortalTemplate(
    kind:
      | "privacy"
      | "contact"
      | "auth-login"
      | "auth-signup"
      | "auth-reset-password"
      | "auth-otp"
      | "system-announcement",
  ) {
    const templates = {
      privacy: {
        type: "LEGAL",
        title: "Privacy Policy",
        slug: "privacy-policy",
        excerpt: "How NexaFlow collects, uses, protects, and retains customer data.",
        body: "Last updated: August 2026\n\nDescribe the personal data you collect, why it is used, retention periods, subprocessors, user rights, and your contact details. Replace this starter text before publishing.",
        metaTitle: "Privacy Policy | NexaFlow AI",
        metaDescription: "Read the NexaFlow AI privacy policy.",
      },
      contact: {
        type: "PAGE",
        title: "Contact Us",
        slug: "contact-us",
        excerpt: "Contact the NexaFlow sales, onboarding, and support teams.",
        body: "Sales: sales@example.com\nSupport: support@example.com\n\nAdd your registered office, support hours, phone number, and escalation process here.",
        metaTitle: "Contact Us | NexaFlow AI",
        metaDescription: "Contact NexaFlow AI sales and support.",
      },
      "auth-login": {
        type: "PAGE",
        title: "Convert conversations into repeatable growth.",
        slug: "auth-login",
        excerpt: "Give sales and support teams one official WhatsApp inbox for every customer conversation.",
        body: "Multi-tenant security, audit logs, and role-based access included.",
        metaTitle: "Login experience",
        metaDescription: "Published copy for the customer and operator login screen.",
      },
      "auth-signup": {
        type: "PAGE",
        title: "Set up WhatsApp for your business.",
        slug: "auth-signup",
        excerpt: "Start with official Meta onboarding, a shared team inbox, templates, contacts, and governed automation.",
        body: "Your account stays isolated, encrypted, and auditable from day one.",
        metaTitle: "Signup experience",
        metaDescription: "Published copy for the signup screen.",
      },
      "auth-reset-password": {
        type: "PAGE",
        title: "Secure access without slowing your team down.",
        slug: "auth-reset-password",
        excerpt: "Recover access through a verified, time-limited reset flow and return to your customer queue.",
        body: "Passwords, sessions, and recovery events are protected and audited.",
        metaTitle: "Password recovery experience",
        metaDescription: "Published copy for password recovery screens.",
      },
      "auth-otp": {
        type: "PAGE",
        title: "One more check keeps every conversation protected.",
        slug: "auth-otp",
        excerpt: "Complete two-factor verification to sign in to your NexaFlow account.",
        body: "Two-factor challenges are time limited and never expose your account data.",
        metaTitle: "Two-factor authentication experience",
        metaDescription: "Published copy for OTP and verification screens.",
      },
      "system-announcement": {
        type: "PAGE",
        title: "Platform update",
        slug: "system-announcement",
        excerpt: "Add the short, action-oriented message every signed-in user should see.",
        body: "Archive or unpublish this record to remove the banner.",
        metaTitle: "Portal announcement",
        metaDescription: "Published announcement shown across signed-in portals.",
      },
    } as const;
    const template = templates[kind];
    setEditingId(null);
    setType(template.type);
    setTitle(template.title);
    setSlug(template.slug);
    setLocale("en");
    setExcerpt(template.excerpt);
    setBodyText(template.body);
    setMetaTitle(template.metaTitle);
    setMetaDescription(template.metaDescription);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  const refresh = useCallback(async () => {
    if (!isCurrent()) return;
    const version = ++readVersion.current; setReadReady(false);
    try {
      setErr(null);
      const q = typeFilter ? `?type=${typeFilter}` : "";
      const rows = await api.get<Content[]>(`/api/v1/admin/cms${q}`);
      if (!isCurrent() || version !== readVersion.current) return;
      setItems(rows.filter(row => !(row.type === "PAGE" && row.slug === CUSTOMER_TOOL_POLICY_SLUG))); setReadReady(true);
    } catch (e) {
      if (isCurrent() && version === readVersion.current) setErr(e instanceof ApiClientError ? e.message : "Unable to load content (Super Admin only).");
    }
  }, [typeFilter, isCurrent]);

  const latestRead = useRef(refresh);
  useLayoutEffect(() => { latestRead.current = refresh; }, [refresh]);

  useEffect(() => {
    if (user) void refresh();
  }, [refresh, user]);

  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!canMutate || createInFlight.current || !isCurrent()) return;
    if (type === "PAGE" && isCustomerToolPolicySlug(slug.trim() || title)) {
      setErr("Use Customer menu availability to edit this reserved configuration."); return;
    }
    createInFlight.current = true; setCreating(true);
    setErr(null);
    setNotice(null);
    try {
      const payload = {
        title: title.trim(),
        slug: slug.trim() || undefined,
        locale: locale.trim() || undefined,
        excerpt: excerpt.trim() || undefined,
        body: bodyText.trim() || undefined,
        metaTitle: metaTitle.trim() || undefined,
        metaDescription: metaDescription.trim() || undefined,
        sortOrder: Number(sortOrder) || 0,
      };
      if (editingId) {
        await api.patch(`/api/v1/admin/cms/${editingId}`, payload);
        if (!isCurrent()) return;
        setNotice("Content changes saved.");
      } else {
        await api.post("/api/v1/admin/cms", { ...payload, type });
        if (!isCurrent()) return;
        setNotice("Content created (draft). Review it, then publish when ready.");
      }
      resetEditor();
      await latestRead.current();
    } catch (e) {
      if (isCurrent()) setErr(e instanceof ApiClientError ? e.message : "Unable to create content.");
    } finally {
      if (isCurrent()) { createInFlight.current = false; setCreating(false); }
    }
  }

  async function setStatus(id: string, status: string) {
    if (!canMutate || !isCurrent()) return;
    try {
      await api.patch(`/api/v1/admin/cms/${id}`, { status });
      await latestRead.current();
    } catch (e) {
      if (isCurrent()) setErr(e instanceof ApiClientError ? e.message : "Unable to update status.");
    }
  }

  async function remove(id: string) {
    if (!canMutate || !isCurrent()) return;
    if (!window.confirm("Delete this content?") || !isCurrent()) return;
    try {
      await api.delete(`/api/v1/admin/cms/${id}`);
      await latestRead.current();
    } catch (e) {
      if (isCurrent()) setErr(e instanceof ApiClientError ? e.message : "Unable to delete.");
    }
  }

  if (invalidated) return <p role="status" className="p-8 text-sm">The browser account changed. Reopen this page to continue.</p>;
  if (loading || !user) {
    return <div className="p-8 text-sm text-slate-500">Loading...</div>;
  }

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <div className="mb-6">
        <p className="nx-mono text-[9px] font-semibold text-[#5c52d6]">SUPER ADMIN · WEBSITE</p>
        <h1 className="nx-display mt-2 text-3xl text-[#17171f]">Website &amp; legal pages</h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-500">
          Manage landing/pricing pages, blogs, FAQs, testimonials, legal pages and SEO meta. Published content is served on the public site.
        </p>
      </div>

      <CustomerToolAvailabilityEditor canWrite={canWrite} />
      {!canWrite && <p role="status" className="nx-surface mb-4 p-3 text-sm">Your role has read-only access. Changes require Owner or Operations.</p>}
      {!readReady && err && <button type="button" className="nx-workspace-button mb-4 min-h-11 px-4" onClick={() => void refresh()}>Retry page data</button>}
      {err && <div className="mb-4 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{err}</div>}
      {notice && <div className="mb-4 rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{notice}</div>}

      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <button type="button" disabled={creating} onClick={() => prefillPortalTemplate("privacy")} className="rounded-2xl border border-[#dedcff] bg-[#f6f5ff] p-4 text-left transition hover:border-[#b9b4ef]">
          <span className="text-sm font-bold text-[#393184]">Privacy Policy</span>
          <span className="mt-1 block text-xs text-[#777783]">Create or replace the public privacy-policy page.</span>
        </button>
        <button type="button" disabled={creating} onClick={() => prefillPortalTemplate("contact")} className="rounded-2xl border border-[#dce8e3] bg-[#f3faf7] p-4 text-left transition hover:border-[#acd7c5]">
          <span className="text-sm font-bold text-[#176f54]">Contact Us</span>
          <span className="mt-1 block text-xs text-[#777783]">Manage public sales, support and office details.</span>
        </button>
        <button type="button" disabled={creating} onClick={() => prefillPortalTemplate("auth-login")} className="rounded-2xl border border-[#d8e5f2] bg-[#f5f9fd] p-4 text-left transition hover:border-[#aecae4]">
          <span className="text-sm font-bold text-[#285f91]">Login &amp; auth pages</span>
          <span className="mt-1 block text-xs text-[#777783]">Start login copy, then use the presets below for signup, reset and OTP.</span>
        </button>
        <button type="button" disabled={creating} onClick={() => prefillPortalTemplate("system-announcement")} className="rounded-2xl border border-[#f2dfbd] bg-[#fff9ed] p-4 text-left transition hover:border-[#e6c788]">
          <span className="text-sm font-bold text-[#8a5b11]">Portal announcement</span>
          <span className="mt-1 block text-xs text-[#777783]">Publish a dismissible banner across every signed-in panel.</span>
        </button>
      </div>

      <div className="mb-5 flex flex-wrap items-center gap-2 rounded-2xl border border-[#e4e4eb] bg-white p-3 text-xs text-[#777783]">
        <span className="font-bold text-[#3d3d49]">Auth presets:</span>
        {(["auth-signup", "auth-reset-password", "auth-otp"] as const).map((preset) => (
          <button
            key={preset}
            type="button"
            disabled={creating} onClick={() => prefillPortalTemplate(preset)}
            className="rounded-full border border-[#dedcff] bg-[#f8f7ff] px-3 py-1.5 font-semibold text-[#5147c3] hover:bg-[#efedff]"
          >
            {preset === "auth-signup" ? "Signup" : preset === "auth-reset-password" ? "Reset password" : "OTP / verification"}
          </button>
        ))}
        <span className="ml-auto">Only PUBLISHED records affect the live UI.</span>
      </div>

      <div className="grid gap-6 lg:grid-cols-[380px,1fr]">
        <form onSubmit={create} className="h-fit rounded-2xl border border-[#e4e4eb] bg-white p-5 shadow-sm lg:sticky lg:top-20"><fieldset disabled={!canMutate || creating} className="min-w-0">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-base font-bold text-slate-950">{editingId ? "Edit content" : "New content"}</h2>
            {editingId && <button type="button" onClick={resetEditor} className="text-xs font-semibold text-[#5c52d6] hover:underline">Cancel edit</button>}
          </div>
          <label className="mt-3 block text-sm font-medium text-slate-700">
            Type
            <select disabled={Boolean(editingId)} value={type} onChange={(e) => setType(e.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm disabled:bg-slate-100">
              {TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </label>
          <label className="mt-3 block text-sm font-medium text-slate-700">
            Title
            <input value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={240} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
          </label>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <label className="block text-sm font-medium text-slate-700">
              Slug (optional)
              <input value={slug} onChange={(e) => setSlug(e.target.value)} placeholder="auto from title" className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm" />
            </label>
            <label className="block text-sm font-medium text-slate-700">
              Locale
              <input value={locale} onChange={(e) => setLocale(e.target.value)} maxLength={10} className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm" />
            </label>
          </div>
          <label className="mt-3 block text-sm font-medium text-slate-700">
            Excerpt
            <input value={excerpt} onChange={(e) => setExcerpt(e.target.value)} maxLength={1000} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
          </label>
          <label className="mt-3 block text-sm font-medium text-slate-700">
            Body
            <textarea value={bodyText} onChange={(e) => setBodyText(e.target.value)} rows={9} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
          </label>
          <label className="mt-3 block text-sm font-medium text-slate-700">
            SEO title
            <input value={metaTitle} onChange={(e) => setMetaTitle(e.target.value)} maxLength={240} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
          </label>
          <label className="mt-3 block text-sm font-medium text-slate-700">
            SEO description
            <textarea value={metaDescription} onChange={(e) => setMetaDescription(e.target.value)} maxLength={400} rows={2} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
          </label>
          <label className="mt-3 block text-sm font-medium text-slate-700">
            Sort order
            <input type="number" value={sortOrder} onChange={(e) => setSortOrder(e.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
          </label>
          <button type="submit" className="nx-button nx-button-primary mt-4 w-full justify-center">{editingId ? "Save changes" : "Create draft"}</button>
        </fieldset></form>

        <div>
          <div className="mb-3 flex items-center gap-2">
            <label className="text-sm font-medium text-slate-700">Filter type</label>
            <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} className="rounded-md border border-slate-300 px-2 py-1.5 text-sm">
              <option value="">All</option>
              {TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </div>
          <div className="space-y-3">
            {items.length === 0 && <p className="text-sm text-slate-500">No content yet.</p>}
            {items.map((c) => (
              <div key={c.id} className="rounded-md border border-slate-200 bg-white p-4 shadow-sm">
                <div className="flex items-center justify-between">
                  <div>
                    <span className="text-sm font-medium text-slate-800">{c.title}</span>
                    <span className="ml-2 text-xs text-slate-400">{c.type} · /{c.slug} · {c.locale}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className={`rounded-full border px-2 py-0.5 text-xs font-medium ${STATUS_STYLES[c.status]}`}>{c.status}</span>
                    <button onClick={() => void remove(c.id)} disabled={!canMutate} className="text-xs text-slate-400 hover:text-red-600">Delete</button>
                  </div>
                </div>
                {c.excerpt && <p className="mt-1 text-sm text-slate-500">{c.excerpt}</p>}
                <div className="mt-3 flex gap-2">
                  <button onClick={() => edit(c)} disabled={!canMutate || creating} className="rounded-md border border-[#dedcff] bg-[#f6f5ff] px-3 py-1.5 text-sm font-semibold text-[#5147c3] hover:bg-[#eeedff]">Edit</button>
                  {c.status !== "PUBLISHED" && (
                    <button onClick={() => void setStatus(c.id, "PUBLISHED")} disabled={!canMutate} className="rounded-md bg-emerald-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-emerald-700">Publish</button>
                  )}
                  {c.status === "PUBLISHED" && (
                    <button onClick={() => void setStatus(c.id, "DRAFT")} disabled={!canMutate} className="rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50">Unpublish</button>
                  )}
                  {c.status !== "ARCHIVED" && (
                    <button onClick={() => void setStatus(c.id, "ARCHIVED")} disabled={!canMutate} className="rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50">Archive</button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </DashboardShell>
  );
}
