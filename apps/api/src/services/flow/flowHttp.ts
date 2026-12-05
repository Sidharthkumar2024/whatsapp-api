import { request as requestHttp, type IncomingMessage } from "node:http";
import { request as requestHttps } from "node:https";
import { brotliDecompressSync, gunzipSync, inflateSync } from "node:zlib";
import { resolvePublicWebhookDestination } from "../../lib/ssrfGuard";

const MAX_RESPONSE_BYTES = 1024 * 1024;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const utf8 = new TextDecoder();

async function readResponseBody(response: IncomingMessage, maxResponseBytes: number): Promise<Buffer | null> {
  try {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of response) {
      size += chunk.length;
      if (size > maxResponseBytes) return null;
      chunks.push(chunk);
    }
    const body = Buffer.concat(chunks, size);
    if (!size) return body;
    const limit = { maxOutputLength: maxResponseBytes };
    switch (response.headers["content-encoding"]?.toLowerCase()) {
      case "gzip": return gunzipSync(body, limit);
      case "br": return brotliDecompressSync(body, limit);
      case "deflate": return inflateSync(body, limit);
      default: return body;
    }
  } catch {
    return null;
  }
}

interface PublicRequestOptions {
  method: string;
  headers: Record<string, string>;
  body?: string;
  signal: AbortSignal;
  maxResponseBytes?: number;
  redirect?: "manual";
  httpsOnly?: boolean;
  /** Recheck a durable claim after DNS validation, immediately before opening the request. */
  beforeRequest?: () => Promise<void>;
}

export async function requestPublicBytes(url: string, options: PublicRequestOptions): Promise<{ status: number; contentType: string; body: Buffer | null; location?: string }> {
  const { method, body, signal, maxResponseBytes = MAX_RESPONSE_BYTES, redirect, httpsOnly } = options;
  if (["CONNECT", "TRACE", "TRACK"].includes(method.toUpperCase())) throw new Error("Unsupported HTTP method.");
  if (body !== undefined && ["GET", "HEAD"].includes(method.toUpperCase())) throw new Error("This HTTP method cannot have a body.");
  signal.throwIfAborted();
  const destination = await resolvePublicWebhookDestination(url, { allowHttp: !httpsOnly, signal });
  signal.throwIfAborted();
  await options.beforeRequest?.();
  signal.throwIfAborted();

  const headers = new Headers(options.headers);
  // The validated URL owns Host/TLS, and Node owns connection and framing.
  for (const header of ["host", "connection", "upgrade", "transfer-encoding", "content-length"]) headers.delete(header);
  if (body !== undefined) headers.set("content-length", String(Buffer.byteLength(body)));
  if (!headers.has("accept-encoding")) headers.set("accept-encoding", "gzip, deflate, br");
  if (!headers.has("accept")) headers.set("accept", "*/*");

  const request = destination.url.protocol === "https:" ? requestHttps : requestHttp;
  return new Promise((resolve, reject) => {
    let receivedResponse = false;
    const outgoing = request(destination.url, {
      agent: false,
      lookup: destination.lookup,
      rejectUnauthorized: true,
      method,
      headers: Object.fromEntries(headers),
      signal,
    }, (response) => {
      receivedResponse = true;
      const status = response.statusCode ?? 0;
      const contentType = response.headers["content-type"] ?? "";
      const location = response.headers.location;
      const isRedirect = REDIRECT_STATUSES.has(status);
      if (isRedirect || (!redirect && status >= 300 && status < 400 && location)) {
        response.destroy();
        if (redirect === "manual") resolve({ status, contentType, body: null, location });
        else reject(new Error(`Redirects are not allowed for flow requests (HTTP ${status}).`));
        return;
      }
      void readResponseBody(response, maxResponseBytes).then((content) => resolve({
        status,
        contentType,
        body: content,
      }));
    });
    outgoing.once("upgrade", (_response, socket) => {
      socket.destroy();
      reject(new Error("Protocol upgrades are not allowed for flow requests."));
    });
    outgoing.once("error", (error) => { if (!receivedResponse) reject(error); });
    outgoing.once("close", () => {
      if (!receivedResponse) reject(new Error("Flow request closed before receiving a response."));
    });
    outgoing.end(body);
  });
}

export async function requestPublicUrl(url: string, options: PublicRequestOptions): Promise<{ status: number; contentType: string; body: string | null; location?: string }> {
  const response = await requestPublicBytes(url, options);
  return { ...response, body: response.body === null ? null : utf8.decode(response.body) };
}

export { requestPublicUrl as requestFlowUrl };

export function parseFlowResponseJson(body: string | null): unknown {
  if (body === null) return null;
  try {
    return JSON.parse(body) as unknown;
  } catch {
    return null;
  }
}
