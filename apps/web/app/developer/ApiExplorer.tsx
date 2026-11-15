import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Copy, Download, Search } from "lucide-react";
import { API_BASE, getBrowserAccessToken } from "../../src/lib/api";

type Method = "get" | "post" | "patch";
interface Operation {
  summary: string;
  description?: string;
  tags?: string[];
  responses: Record<string, { description?: string; $ref?: string }>;
}
interface OpenApiDocument {
  openapi: string;
  paths: Record<string, Partial<Record<Method, Operation>>>;
}

const METHODS: readonly Method[] = ["get", "post", "patch"];
const LANGUAGES = ["cURL", "JavaScript", "Python"] as const;
type Language = (typeof LANGUAGES)[number];
const panel = "min-w-0 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4 sm:p-5";
const codeBlock = "overflow-auto rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-3 font-mono text-xs leading-relaxed text-[var(--nx-text)]";

async function loadSpecification(): Promise<OpenApiDocument> {
  const token = await getBrowserAccessToken();
  if (!token) throw new Error("Sign in to view the OpenAPI specification.");
  const response = await fetch(`${API_BASE}/api/v1/api-keys/openapi.json`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`Unable to load the OpenAPI specification (${response.status}).`);
  return response.json();
}

function statusExample(language: Language, baseUrl: string) {
  const url = JSON.stringify(`${baseUrl}/api/public/v1/status`);
  if (language === "JavaScript") return `const response = await fetch(${url}, {
  headers: { Authorization: \`Bearer \${process.env.NEXAFLOW_API_KEY}\` },
});
console.log(response.status, await response.json());`;
  if (language === "Python") return `import json
import os
from urllib.request import Request, urlopen

request = Request(${url}, headers={
    "Authorization": "Bearer " + os.environ["NEXAFLOW_API_KEY"],
})
with urlopen(request, timeout=10) as response:
    print(response.status, json.load(response))`;
  return `curl -sS -i ${url} \\
  -H "Authorization: Bearer $NEXAFLOW_API_KEY"`;
}

export function CopyButton({ value, label }: { value: string; label: string }) {
  const [message, setMessage] = useState("");
  useEffect(() => setMessage(""), [value]);
  return <div className="flex flex-wrap items-center gap-2">
    <button type="button" className="nx-workspace-button min-h-10" onClick={async () => {
      try {
        await navigator.clipboard.writeText(value);
        setMessage("Copied.");
      } catch {
        setMessage("Could not copy. Select the text to copy it manually.");
      }
    }}><Copy className="size-4" aria-hidden="true" />{label}</button>
    <span role="status" className="text-xs text-[var(--nx-muted)]">{message}</span>
  </div>;
}

export function ApiExplorer() {
  const request = useRef<Promise<OpenApiDocument> | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [spec, setSpec] = useState<OpenApiDocument | null>(null);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [method, setMethod] = useState("");
  const [category, setCategory] = useState("");
  const [showJson, setShowJson] = useState(false);
  const [language, setLanguage] = useState<Language>("cURL");

  useEffect(() => {
    let active = true;
    request.current ??= loadSpecification();
    request.current.then((document) => {
      if (active) setSpec(document);
    }).catch((e: unknown) => {
      if (active) setError(e instanceof Error ? e.message : "Unable to load the OpenAPI specification.");
    });
    return () => { active = false; };
  }, [attempt]);

  const operations = Object.entries(spec?.paths ?? {}).flatMap(([path, methods]) =>
    METHODS.flatMap((verb) => methods[verb] ? [{ path, verb, operation: methods[verb] }] : []));
  const groups = [...new Set(operations.flatMap(({ operation }) => operation.tags ?? []))].sort();
  const needle = search.trim().toLowerCase();
  const matches = operations.filter(({ path, verb, operation }) =>
    (!method || verb === method) && (!category || operation.tags?.includes(category)) &&
    `${verb} ${path} ${operation.summary} ${operation.description ?? ""}`.toLowerCase().includes(needle));
  const json = showJson && spec ? JSON.stringify(spec, null, 2) : "";
  const sample = statusExample(language, API_BASE);

  function downloadSpec() {
    if (!spec) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(spec, null, 2)], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "nexaflow-openapi.json";
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return <div className="mb-5 grid min-w-0 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,380px)]">
    <section className={panel} aria-labelledby="api-explorer-heading">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="api-explorer-heading" className="scroll-mt-24 text-lg font-semibold text-[var(--nx-text)]">API explorer</h2>
          <p className="mt-1 text-sm text-[var(--nx-muted)]">Public API v1{spec ? ` · OpenAPI ${spec.openapi}` : ""}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={!spec} onClick={downloadSpec} className="nx-workspace-button min-h-10">
            <Download className="size-4" aria-hidden="true" />OpenAPI JSON
          </button>
          <button type="button" disabled={!spec} onClick={() => setShowJson((show) => !show)} aria-expanded={showJson} aria-controls="developer-spec-preview" className="nx-workspace-button min-h-10">
            {showJson ? "Hide spec" : "View spec"}
          </button>
        </div>
      </div>
      {showJson && <div id="developer-spec-preview" className="mt-4 space-y-2" aria-label="OpenAPI preview" role="region">
        <CopyButton value={json} label="Copy JSON" />
        <pre tabIndex={0} className={`${codeBlock} max-h-56 whitespace-pre-wrap break-words`}><code>{json}</code></pre>
      </div>}
      {error ? <div role="alert" className="mt-4 flex flex-wrap items-center gap-3 text-sm text-[var(--nx-muted)]">
        {error}
        <button type="button" className="nx-workspace-button min-h-10" onClick={() => {
          request.current = null;
          setError("");
          setAttempt((current) => current + 1);
        }}>Retry</button>
      </div> : !spec ? <p role="status" className="mt-4 text-sm text-[var(--nx-muted)]">Loading API operations…</p> : <>
        <div className="mt-4 grid gap-3 sm:grid-cols-[minmax(0,1fr)_130px_150px]">
          <label className="block min-w-0 text-sm font-medium text-[var(--nx-text)]">Search endpoints
            <div className="relative mt-1">
              <Search className="pointer-events-none absolute left-3 top-3 size-4 text-[var(--nx-muted)]" aria-hidden="true" />
              <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Path or operation" type="search" className="nx-workspace-field min-h-10 w-full pl-9" />
            </div>
          </label>
          <label className="block text-sm font-medium text-[var(--nx-text)]">Method
            <select value={method} onChange={(event) => setMethod(event.target.value)} className="nx-workspace-field nx-workspace-select mt-1 min-h-10 w-full">
              <option value="">All methods</option>
              {METHODS.map((verb) => <option key={verb} value={verb}>{verb.toUpperCase()}</option>)}
            </select>
          </label>
          <label className="block text-sm font-medium text-[var(--nx-text)]">Group
            <select value={category} onChange={(event) => setCategory(event.target.value)} className="nx-workspace-field nx-workspace-select mt-1 min-h-10 w-full">
              <option value="">All groups</option>
              {groups.map((group) => <option key={group}>{group}</option>)}
            </select>
          </label>
        </div>
        <p className="mb-2 mt-4 text-xs text-[var(--nx-muted)]" role="status">{matches.length} of {operations.length} operations</p>
        {matches.length > 0 ? <div className="max-h-[28rem] divide-y divide-[var(--nx-border)] overflow-auto rounded-lg border border-[var(--nx-border)]" role="region" aria-label="Public API endpoints" tabIndex={0}>
          {matches.map(({ path, verb, operation }) => <details key={`${verb}-${path}`} className="px-3 py-2">
            <summary className="cursor-pointer rounded-md py-1.5 text-sm text-[var(--nx-text)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--ag-green-strong)]">
              <span className="mx-2 inline-block min-w-12 rounded bg-[var(--nx-surface-raised)] px-1 py-0.5 text-center font-mono text-xs font-semibold">{verb.toUpperCase()}</span>
              <code className="break-all text-xs">{path}</code>
              <span className="ml-2 text-xs text-[var(--nx-muted)]">{operation.summary}</span>
            </summary>
            <div className="space-y-2 pb-1 pl-4 pt-2 text-sm text-[var(--nx-muted)]">
              {operation.description && <p>{operation.description}</p>}
              <ul aria-label="Documented responses" className="space-y-1">
                {Object.entries(operation.responses).map(([code, { description }]) => <li key={code}><code className="mr-2 font-semibold text-[var(--nx-text)]">{code}</code>{description ?? (code === "429" ? "Rate limited" : "See OpenAPI for the response schema.")}</li>)}
              </ul>
            </div>
          </details>)}
        </div> : <div className="rounded-lg border border-dashed border-[var(--nx-border)] p-4 text-sm text-[var(--nx-muted)]">No operations match these filters.</div>}
      </>}
    </section>

    <section className={panel} aria-labelledby="api-key-check-heading">
      <h2 id="api-key-check-heading" className="text-lg font-semibold text-[var(--nx-text)]">Check an API key</h2>
      <p className="mt-1 text-sm text-[var(--nx-muted)]">Set <code>NEXAFLOW_API_KEY</code> in your local environment. This example reads key status.</p>
      <div className="my-3 flex flex-wrap gap-1" role="group" aria-label="Example language">
        {LANGUAGES.map((option) => <button key={option} type="button" aria-pressed={option === language} onClick={() => setLanguage(option)} className={`nx-workspace-button min-h-10 px-3 ${option === language ? "nx-workspace-button-primary" : ""}`}>{option}</button>)}
      </div>
      <pre tabIndex={0} aria-label={`${language} example`} className={`${codeBlock} mb-3 whitespace-pre-wrap break-words`}><code>{sample}</code></pre>
      <CopyButton value={sample} label="Copy example" />
      <p className="mt-3 text-xs leading-relaxed text-[var(--nx-muted)]">Check <code>RateLimit-Remaining</code> before retrying. A <code>429</code> returns <code>Retry-After</code>. <Link href="/api-docs#errors" className="font-semibold text-[var(--nx-text)] underline underline-offset-2">Error codes</Link></p>
    </section>
  </div>;
}
