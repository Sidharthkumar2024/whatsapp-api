// =====================================================================
// Import a WhatsApp Flow from Meta as a new draft form (ADR-076).
//
// The import is a copy: the new form has no metaFlowId, so publishing it
// creates its own flow on Meta with NexaFlow field names, and responses map
// back to its questions. Flow JSON parts NexaFlow can't edit (dynamic data,
// images, opt-ins, conditionals, pickers…) are left out and listed.
//
// The Flow JSON is downloaded from the signed link Meta returns; only Meta
// CDN hosts are fetched, with a time and size limit.
// =====================================================================
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { META_GRAPH_BASE } from "../lib/metaGraph";
import type { FlowsConfig } from "./whatsappFlowsApi.service";
import { MAX_FORM_SCREENS, type FormQuestionType } from "./whatsappForm.service";

const MAX_FIELDS = 50;
const MAX_FLOW_JSON_BYTES = 1_000_000;
const MAX_OPTIONS = 20;
export const MAX_META_FLOW_CURSOR_LENGTH = 2048;
const META_CDN_HOST = /(^|\.)(fbsbx\.com|fbcdn\.net|facebook\.com|whatsapp\.net)$/i;

export interface ImportedQuestion {
  id: string;
  type: FormQuestionType;
  label: string;
  required: boolean;
  options?: string[];
}
export interface ImportedScreen {
  id: string;
  title: string;
  buttonLabel?: string;
  questions: ImportedQuestion[];
}
export interface ImportResult {
  screens: ImportedScreen[];
  skipped: string[];
}

const INPUT_TYPES: Record<string, FormQuestionType> = {
  text: "SHORT_ANSWER", email: "EMAIL", number: "NUMBER", phone: "PHONE", password: "PASSWORD", passcode: "PASSWORD",
};
const CHOICE: Record<string, FormQuestionType> = { RadioButtonsGroup: "MULTIPLE_CHOICE", CheckboxGroup: "CHECKBOXES", Dropdown: "DROPDOWN" };
const TEXT_TYPES = new Set(["TextHeading", "TextSubheading", "TextBody", "TextCaption"]);

function screenId(raw: unknown, used: Set<string>, index: number): string {
  let id = String(raw ?? "").toUpperCase().replace(/[^A-Z_]/g, "_").replace(/^_+/, "").slice(0, 46) || `SCREEN_${"ABCDEFGHIJ"[index]}`;
  if (!/^[A-Z]/.test(id)) id = `S_${id}`.slice(0, 46);
  if (id === "SUCCESS") id = "SUCCESS_STEP";
  let out = id;
  for (let n = 0; used.has(out); n += 1) out = `${id}_${"ABCDEFGHIJ"[n] ?? "X"}`;
  used.add(out);
  return out;
}

function questionId(name: unknown, used: Set<string>): string {
  const base = String(name ?? "").replace(/^q_/, "").replace(/[^A-Za-z0-9_]/g, "_").slice(0, 60) || "field";
  let out = base;
  for (let n = 2; used.has(out); n += 1) out = `${base}_${n}`;
  used.add(out);
  return out;
}

function text(v: unknown, max: number): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

function dynamic(value: unknown): boolean {
  return typeof value === "string" && value.includes("${");
}

function conditional(component: Record<string, unknown>): boolean {
  return component.visible === false || dynamic(component.visible) || dynamic(component.required) || dynamic(component.enabled);
}

/** Inputs may sit directly in the layout or inside a (older) Form component. */
function flatten(children: unknown): Array<Record<string, unknown>> {
  if (!Array.isArray(children)) return [];
  return children.flatMap((c) => {
    if (!c || typeof c !== "object") return [];
    const comp = c as Record<string, unknown>;
    return comp.type === "Form" && !conditional(comp) ? flatten(comp.children) : [comp];
  });
}

/** Pure: Meta Flow JSON → screens of form questions, plus what was left out. */
export function flowJsonToForm(json: unknown): ImportResult {
  const root = (json ?? {}) as { screens?: unknown; data_api_version?: unknown };
  if (!Array.isArray(root.screens) || root.screens.length === 0) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "This flow has no screens to import.");
  }
  const skipped: string[] = [];
  if (root.data_api_version) skipped.push("Data from your own server (screens are imported without it)");
  const screens: ImportedScreen[] = [];
  const usedScreens = new Set<string>();
  const usedQuestions = new Set<string>();
  let fields = 0;

  for (const [index, rawScreen] of (root.screens as Array<Record<string, unknown>>).entries()) {
    if (!rawScreen || typeof rawScreen !== "object") continue;
    if (screens.length >= MAX_FORM_SCREENS) {
      skipped.push(`Screen ${text(rawScreen.title, 30) || index + 1} (over ${MAX_FORM_SCREENS} screens)`);
      continue;
    }
    const layout = (rawScreen.layout ?? {}) as { children?: unknown };
    const questions: ImportedQuestion[] = [];
    let buttonLabel: string | undefined;
    for (const comp of flatten(layout.children)) {
      const type = String(comp.type ?? "");
      if (conditional(comp)) {
        skipped.push(`${type || "Unknown part"} (hidden or conditional)`);
        continue;
      }
      if (type === "Footer") {
        if (dynamic(comp.label)) skipped.push("Dynamic button label");
        else buttonLabel = text(comp.label, 20) || buttonLabel;
        continue;
      }
      if (dynamic(comp.label) || (TEXT_TYPES.has(type) && dynamic(comp.text))) {
        skipped.push(`${type} (dynamic text)`);
        continue;
      }
      if (fields >= MAX_FIELDS) {
        skipped.push(`${type} (over ${MAX_FIELDS} fields)`);
        continue;
      }
      let q: ImportedQuestion | null = null;
      if (type === "TextInput") {
        const input = String(comp["input-type"] ?? "text");
        if (!Object.prototype.hasOwnProperty.call(INPUT_TYPES, input)) {
          skipped.push("TextInput (unsupported input type)");
          continue;
        }
        const kind = INPUT_TYPES[input];
        q = { id: questionId(comp.name, usedQuestions), type: kind, label: text(comp.label, 160), required: comp.required === true };
      } else if (type === "TextArea") {
        q = { id: questionId(comp.name, usedQuestions), type: "PARAGRAPH", label: text(comp.label, 160), required: comp.required === true };
      } else if (type === "DatePicker") {
        q = { id: questionId(comp.name, usedQuestions), type: "DATE", label: text(comp.label, 160), required: comp.required === true };
      } else if (Object.prototype.hasOwnProperty.call(CHOICE, type)) {
        const source = comp["data-source"];
        if (!Array.isArray(source)) {
          skipped.push(`${text(comp.label, 60) || type} (options loaded from data)`);
          continue;
        }
        const options = new Map<string, string>();
        for (const item of source) {
          const option = item as { title?: unknown; enabled?: unknown } | null;
          const title = text(option?.title, 60);
          const key = title.toLowerCase();
          if (title && !dynamic(option?.title) && option?.enabled !== false && !dynamic(option?.enabled) && !options.has(key) && options.size < MAX_OPTIONS) {
            options.set(key, title);
          }
        }
        if (options.size < 2) {
          skipped.push(`${text(comp.label, 60) || type} (fewer than two usable options)`);
          continue;
        }
        if (options.size < source.length) skipped.push(`${text(comp.label, 60) || type} (some options omitted)`);
        q = { id: questionId(comp.name, usedQuestions), type: CHOICE[type], label: text(comp.label, 160), required: comp.required === true, options: [...options.values()] };
      } else if (TEXT_TYPES.has(type)) {
        const value = text(comp.text, 160);
        if (value) q = { id: questionId(`text_${index}_${questions.length}`, usedQuestions), type: "CAPTION", label: value, required: false };
      } else {
        skipped.push(type || "Unknown part");
        continue;
      }
      if (!q) continue;
      questions.push(q);
      fields += 1;
    }
    // A screen with only text (e.g. a closing "thank you") has nothing to collect.
    if (!questions.some((q) => q.type !== "CAPTION")) {
      fields -= questions.length;
      continue;
    }
    if (dynamic(rawScreen.title)) skipped.push("Dynamic screen title");
    screens.push({
      id: screenId(rawScreen.id, usedScreens, screens.length),
      title: (!dynamic(rawScreen.title) && text(rawScreen.title, 30)) || `Step ${screens.length + 1}`,
      ...(buttonLabel ? { buttonLabel } : {}),
      questions,
    });
  }
  if (screens.length === 0) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "This flow has no fields NexaFlow can edit.");
  return { screens, skipped: [...new Set(skipped)] };
}

async function readFlowAsset(res: Response): Promise<string> {
  const tooLarge = () => new ApiError(ErrorCodes.BAD_REQUEST, 400, "This flow is too large to import.");
  if (Number(res.headers.get("content-length")) > MAX_FLOW_JSON_BYTES) {
    void res.body?.cancel().catch(() => undefined);
    throw tooLarge();
  }
  const reader = res.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_FLOW_JSON_BYTES) {
        void reader.cancel().catch(() => undefined);
        throw tooLarge();
      }
      chunks.push(value);
    }
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError(ErrorCodes.BAD_REQUEST, 502, "Could not download the flow from WhatsApp.");
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, bytes).toString("utf8");
}

export interface MetaFlowSummary {
  id: string;
  name: string;
  status: string;
  categories: string[];
}

async function graph<T>(cfg: FlowsConfig, path: string): Promise<T> {
  const res = await fetch(`${META_GRAPH_BASE}/${path}`, {
    headers: { Authorization: `Bearer ${cfg.accessToken}` },
    signal: AbortSignal.timeout(15_000),
    redirect: "error",
  }).catch(() => null);
  const body = (await res?.json().catch(() => null)) as (T & { error?: { message?: string } }) | null;
  if (!res?.ok || !body || body.error) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 502, body?.error?.message ? `WhatsApp: ${body.error.message}` : "WhatsApp did not answer. Try again shortly.");
  }
  return body;
}

/** One page of flows from the connected WhatsApp Business Account. */
export async function listMetaFlows(cfg: FlowsConfig, after?: string): Promise<{ flows: MetaFlowSummary[]; nextCursor: string | null }> {
  const query = new URLSearchParams({ fields: "id,name,status,categories", limit: "100" });
  if (after) query.set("after", after);
  const body = await graph<{
    data?: unknown;
    paging?: { next?: string; cursors?: { after?: string } };
  }>(cfg, `${encodeURIComponent(cfg.wabaId)}/flows?${query}`);
  if (!Array.isArray(body.data)) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 502, "WhatsApp did not return a flow list. Try again shortly.");
  }
  const flows = new Map<string, MetaFlowSummary>();
  for (const item of body.data) {
    if (!item || typeof item !== "object") continue;
    const f = item as Record<string, unknown>;
    if (typeof f.id !== "string" || !/^\d{5,30}$/.test(f.id)) continue;
    flows.set(f.id, {
      id: f.id,
      name: text(f.name, 200) || "Untitled flow",
      status: text(f.status, 30) || "UNKNOWN",
      categories: Array.isArray(f.categories) ? f.categories.filter((c): c is string => typeof c === "string").slice(0, 5) : [],
    });
  }
  // Rebuild pagination on the same account edge. Meta's next URL can contain credentials.
  const nextCursor = body.paging?.next ? body.paging.cursors?.after : null;
  if (body.paging?.next && (typeof nextCursor !== "string" || !nextCursor || nextCursor.length > MAX_META_FLOW_CURSOR_LENGTH || nextCursor === after)) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 502, "WhatsApp returned an incomplete flow list. Try again shortly.");
  }
  return { flows: [...flows.values()], nextCursor: nextCursor ?? null };
}

/** Download a flow's Flow JSON through the signed link Meta returns. */
export async function fetchMetaFlowJson(cfg: FlowsConfig, flowId: string): Promise<{ name: string; json: unknown }> {
  const flow = await graph<{ id?: string; name?: string; whatsapp_business_account?: { id?: string } }>(cfg, `${encodeURIComponent(flowId)}?fields=id,name,whatsapp_business_account`);
  if (flow.id !== flowId || flow.whatsapp_business_account?.id !== cfg.wabaId) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "This flow is not in the connected WhatsApp Business Account.");
  }
  const assets = await graph<{ data?: Array<{ asset_type?: string; download_url?: string }> }>(cfg, `${encodeURIComponent(flowId)}/assets`);
  const asset = (assets.data ?? []).find((a) => a.asset_type === "FLOW_JSON" && typeof a.download_url === "string");
  if (!asset?.download_url) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "This flow has no Flow JSON on WhatsApp yet.");
  let url: URL;
  try {
    url = new URL(asset.download_url);
  } catch {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 502, "WhatsApp returned an unusable download link.");
  }
  if (url.protocol !== "https:" || url.port || url.username || url.password || !META_CDN_HOST.test(url.hostname)) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 502, "WhatsApp returned a download link from an unexpected host.");
  }
  const res = await fetch(url, { signal: AbortSignal.timeout(15_000), redirect: "error" }).catch(() => null);
  if (!res?.ok) throw new ApiError(ErrorCodes.BAD_REQUEST, 502, "Could not download the flow from WhatsApp.");
  const raw = await readFlowAsset(res);
  try {
    return { name: text(flow.name, 120) || "Imported flow", json: JSON.parse(raw) };
  } catch {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "The flow's JSON could not be read.");
  }
}
