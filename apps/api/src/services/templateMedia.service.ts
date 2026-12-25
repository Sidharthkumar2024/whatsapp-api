import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { contentTypeForExt, extForContentType, extFromName, readMedia, storeMedia } from "../lib/mediaStorage";
import { META_GRAPH_BASE } from "../lib/metaGraph";
import { requestPublicBytes } from "./flow/flowHttp";
import { getApiUrl, getMetaAppCredentials, isConfiguredMetaId } from "./platformSettings.service";
import { isAuthenticationTemplate, normalizeHeaderType } from "./whatsappTemplate.service";

const MiB = 1024 * 1024;
const policies = {
  image: { mime: ["image/jpeg", "image/png"], max: 5 * MiB, label: "a JPEG or PNG up to 5 MB" },
  video: { mime: ["video/mp4"], max: 16 * MiB, label: "an MP4 up to 16 MB" },
  gif: { mime: ["video/mp4"], max: 3_500_000, label: "an MP4 up to 3.5 MB for the GIF header" },
  document: { mime: ["application/pdf"], max: 20 * MiB, label: "a PDF up to 20 MB" },
} satisfies Record<string, { mime: string[]; max: number; label: string }>;
const sampleNames: Record<string, string> = {
  "image/jpeg": "header.jpg", "image/png": "header.png", "video/mp4": "header.mp4", "application/pdf": "header.pdf",
};
type Kind = keyof typeof policies;

function bad(message: string): never {
  throw new ApiError(ErrorCodes.BAD_REQUEST, 400, message);
}

function supportedKind(kind: string): kind is Kind {
  return Object.prototype.hasOwnProperty.call(policies, kind);
}

export function assertTemplateMediaUpload(kind: string, mimeType: string, bytes: Buffer) {
  if (!supportedKind(kind)) return bad("Choose an image, MP4 video, GIF header MP4, or PDF for this template.");
  const policy = policies[kind];
  if (!policy.mime.includes(mimeType) || bytes.length === 0 || bytes.length > policy.max) {
    return bad(`Upload ${policy.label}.`);
  }
  const valid = mimeType === "image/jpeg" ? bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))
    : mimeType === "image/png" ? bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
    : mimeType === "video/mp4" ? bytes.length >= 12 && bytes.toString("ascii", 4, 8) === "ftyp"
    : bytes.toString("ascii", 0, 5) === "%PDF-";
  if (!valid) return bad("The file contents do not match the selected format.");
}

const tenantFile = /^\/api\/v1\/media\/file\/([A-Za-z0-9_-]+)\/([0-9a-f-]{36}\.[a-z0-9]+)$/;
const existingMetaHandle = /^\d+:[A-Za-z0-9_.:/+=-]{8,1800}$/;

async function loadSample(sample: string, kind: Kind, tenantId: string, apiUrl: string, signal: AbortSignal) {
  let url: URL;
  try {
    url = sample.startsWith("/api/v1/media/file/") ? new URL(sample, apiUrl) : new URL(sample);
  } catch {
    return bad("Choose an uploaded header sample or enter a public HTTPS media URL.");
  }
  const local = tenantFile.exec(url.pathname);
  const configuredApi = new URL(apiUrl);
  const localOrigin = url.origin === configuredApi.origin || (process.env.NODE_ENV !== "production" &&
    ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) &&
    ["localhost", "127.0.0.1", "[::1]"].includes(configuredApi.hostname) && url.port === configuredApi.port);
  let bytes: Buffer;
  let mimeType: string;
  if (local && local[1] !== tenantId) return bad("Choose a header sample from this workspace.");
  if (local && localOrigin) {
    bytes = await readMedia({ tenantId, fileName: local[2] }).catch(() => bad("The uploaded header sample is missing. Upload it again."));
    mimeType = contentTypeForExt(extFromName(local[2]));
  } else {
    if (url.protocol !== "https:" || url.username || url.password) return bad("Header media links must use public HTTPS.");
    const response = await requestPublicBytes(url.href, {
      method: "GET", headers: { accept: policies[kind].mime.join(", ") }, signal,
      maxResponseBytes: policies[kind].max, httpsOnly: true,
    }).catch(() => bad("The header sample URL could not be downloaded. Upload the file or use a direct public HTTPS media link."));
    if (response.status < 200 || response.status >= 300 || !response.body) return bad("The header sample could not be read or exceeds its size limit.");
    bytes = response.body;
    mimeType = response.contentType.split(";")[0].trim().toLowerCase();
  }
  assertTemplateMediaUpload(kind, mimeType, bytes);
  return { bytes, mimeType };
}

const META_CDN_HOST = /(^|\.)(fbsbx\.com|fbcdn\.net|whatsapp\.net)$/i;

/** Meta's own links to a template sample stop working after a while. */
export function isMetaSampleLink(value?: string | null): boolean {
  try { return META_CDN_HOST.test(new URL(value ?? "").hostname); } catch { return false; }
}

/** Save a lasting copy of a sample Meta returned. Keeps Meta's link if it can't be read. */
export async function keepMetaSample(tenantId: string, headerType: string, link: string): Promise<string> {
  const kind = normalizeHeaderType(headerType).toLowerCase();
  if (!supportedKind(kind)) return link;
  try {
    const apiUrl = await getApiUrl();
    const { bytes, mimeType } = await loadSample(link, kind, tenantId, apiUrl, AbortSignal.timeout(20_000));
    const stored = await storeMedia({ tenantId, ext: extForContentType(mimeType, ""), buffer: bytes });
    return new URL(stored.url, apiUrl).href;
  } catch {
    return link;
  }
}

export async function uploadMetaSample(appId: string, token: string, sample: { bytes: Buffer; mimeType: string }, signal: AbortSignal) {
  const startUrl = new URL(`${META_GRAPH_BASE}/${appId}/uploads`);
  startUrl.searchParams.set("file_name", sampleNames[sample.mimeType]);
  startUrl.searchParams.set("file_length", String(sample.bytes.length));
  startUrl.searchParams.set("file_type", sample.mimeType);
  const start = await fetch(startUrl, { method: "POST", headers: { Authorization: `Bearer ${token}` }, signal, redirect: "error" }).catch(() => null);
  const session = await start?.json().catch(() => null) as { id?: unknown } | null | undefined;
  if (!start?.ok || typeof session?.id !== "string" || !/^upload:[a-zA-Z0-9_=.:/-]{1,2048}(?:\?sig=[a-zA-Z0-9_=-]{1,512})?$/.test(session.id)) {
    throw new ApiError(ErrorCodes.INTERNAL_SERVER_ERROR, 502, "Meta could not open a header sample upload. Check the app and WhatsApp connection, then retry.");
  }
  const upload = await fetch(`${META_GRAPH_BASE}/${session.id}`, {
    method: "POST", headers: { Authorization: `OAuth ${token}`, file_offset: "0", "Content-Type": sample.mimeType },
    body: new Uint8Array(sample.bytes), signal, redirect: "error",
  }).catch(() => null);
  const result = await upload?.json().catch(() => null) as { h?: unknown } | null | undefined;
  if (!upload?.ok || typeof result?.h !== "string" || !existingMetaHandle.test(result.h)) {
    throw new ApiError(ErrorCodes.INTERNAL_SERVER_ERROR, 502, "Meta could not accept the header sample. Check the file format and try again.");
  }
  return result.h;
}

interface TemplateMediaDraft {
  category: string;
  templateType?: string | null;
  headerType?: string | null;
  headerMediaUrl?: string | null;
  carousel?: unknown;
}

/** Convert stored sample URLs into Graph handles. The draft retains its preview URLs. */
export async function prepareMetaTemplateMedia<T extends TemplateMediaDraft>(template: T, tenantId: string, token: string): Promise<T> {
  if (isAuthenticationTemplate(template.category, template.templateType)) return template;
  const cards = Array.isArray(template.carousel) ? template.carousel as Array<{ headerType?: string; headerMediaUrl?: string }> : [];
  const hasMedia = (headerType?: string | null) => supportedKind(normalizeHeaderType(headerType).toLowerCase());
  if (!hasMedia(template.headerType) && !cards.some((card) => hasMedia(card.headerType))) return template;
  const [apiUrl, config] = await Promise.all([getApiUrl(), getMetaAppCredentials()]);
  const signal = AbortSignal.timeout(60_000);
  const uploads = new Map<string, string>();
  async function handle(headerType?: string | null, url?: string | null) {
    const kind = normalizeHeaderType(headerType).toLowerCase();
    if (!supportedKind(kind)) return url;
    const sample = url?.trim();
    if (!sample) return bad("Provide a sample file for each media header before submitting to Meta.");
    if (existingMetaHandle.test(sample)) return sample;
    if (!isConfiguredMetaId(config.appId)) return bad("Configure the Meta App ID before submitting a media header template.");
    const key = `${kind}:${sample}`;
    const saved = uploads.get(key);
    if (saved) return saved;
    const uploaded = await uploadMetaSample(config.appId, token, await loadSample(sample, kind, tenantId, apiUrl, signal), signal);
    uploads.set(key, uploaded);
    return uploaded;
  }
  const headerMediaUrl = await handle(template.headerType, template.headerMediaUrl);
  const carousel = [];
  for (const card of cards) carousel.push({ ...card, headerMediaUrl: await handle(card.headerType, card.headerMediaUrl) });
  return { ...template, headerMediaUrl, ...(cards.length && { carousel }) };
}
