import { request as requestHttp, type IncomingMessage } from "node:http";
import { request as requestHttps } from "node:https";
import { brotliDecompressSync, gunzipSync, inflateSync } from "node:zlib";
import { resolvePublicWebhookDestination } from "../../lib/ssrfGuard";

const MAX_RESPONSE_BYTES = 1024 * 1024;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const utf8 = new TextDecoder();

async function readResponseBody(response: IncomingMessage): Promise<string | null> {
  try {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of response) {
      size += chunk.length;
      if (size > MAX_RESPONSE_BYTES) return null;
      chunks.push(chunk);
    }
    const body = Buffer.concat(chunks, size);
    if (!size) return "";
    const limit = { maxOutputLength: MAX_RESPONSE_BYTES };
    switch (response.headers["content-encoding"]?.toLowerCase()) {
      case "gzip": return utf8.decode(gunzipSync(body, limit));
      case "br": return utf8.decode(brotliDecompressSync(body, limit));
      case "deflate": return utf8.decode(inflateSync(body, limit));
      default: return utf8.decode(body);
    }
  } catch {
    return null;
  }
}

export async function requestFlowUrl(url: string, options: {
  method: string;
  headers: Record<string, string>;
  body?: string;
  signal: AbortSignal;
}): Promise<{ status: number; contentType: string; body: string | null }> {
  const { method, body, signal } = options;
  if (["CONNECT", "TRACE", "TRACK"].includes(method.toUpperCase())) throw new Error("Unsupported HTTP method.");
  if (body !== undefined && ["GET", "HEAD"].includes(method.toUpperCase())) throw new Error("This HTTP method cannot have a body.");
  const destination = await resolvePublicWebhookDestination(url, { allowHttp: true });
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
      if (REDIRECT_STATUSES.has(status) || (status >= 300 && status < 400 && response.headers.location)) {
        response.destroy();
        reject(new Error(`Redirects are not allowed for flow requests (HTTP ${status}).`));
        return;
      }
      void readResponseBody(response).then((content) => resolve({
        status,
        contentType: response.headers["content-type"] ?? "",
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

export function parseFlowResponseJson(body: string | null): unknown {
  if (body === null) return null;
  try {
    return JSON.parse(body) as unknown;
  } catch {
    return null;
  }
}
