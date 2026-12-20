// Server-side ES module. No dependencies and no global credential state.
const routes = {
  status: ["GET", "status"],
  numbers: ["GET", "numbers"],
  contacts: ["GET", "contacts"],
  contact: ["GET", "contacts/:id"],
  createContact: ["POST", "contacts"],
  updateContact: ["PATCH", "contacts/:id"],
  leads: ["GET", "leads"],
  lead: ["GET", "leads/:id"],
  createLead: ["POST", "leads"],
  updateLead: ["PATCH", "leads/:id"],
  conversations: ["GET", "conversations"],
  messages: ["GET", "conversations/:id/messages"],
  templateProof: ["GET", "templates/:id/exact"],
  sendExactTemplate: ["POST", "messages/template-exact"],
  sendTemplate: ["POST", "messages/template"],
  sendText: ["POST", "messages/text"],
  reminderEvent: ["POST", "reminders/events"],
  triggerFlow: ["POST", "flows/trigger"],
  flowWebhook: ["POST", "flows/webhook"],
};

function requestFor([method, path], args) {
  if (path.includes(":id")) {
    const id = args.shift();
    if (typeof id !== "string" || !/^[a-zA-Z0-9_-]{1,191}$/.test(id)) throw new TypeError("Expected a resource ID");
    path = path.replace(":id", id);
  }
  const data = args[0] ?? {};
  if (args.length > 1 || typeof data !== "object" || Array.isArray(data)) throw new TypeError("Expected a single parameter object");
  const url = new URL("/api/public/v1/" + path, "https://api.nexadly.com");
  if (method !== "GET") {
    if (!Object.keys(data).length) throw new TypeError("Request body required");
    return { method, url: url.href, body: JSON.stringify(data) };
  }
  for (const [key, value] of Object.entries(data)) {
    if (value === undefined) continue;
    if (!["string", "boolean", "number"].includes(typeof value)) throw new TypeError("Expected a scalar query value");
    if (key === "active" && !["true","false","1","0"].includes(String(value))) throw new TypeError("Invalid active filter");
    url.searchParams.set(key, String(value));
  }
  return { method, url: url.href };
}

export class NexadlyError extends Error {
  constructor(status, code, retryAfter = null) {
    super("Nexadly API " + code + (status ? " (" + status + ")" : ""));
    this.name = "NexadlyError";
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
  }
}

export function createNexadly({ apiKey, preview = true, allowWrites = false, timeoutMs = 15000 } = {}) {
  if (typeof preview !== "boolean" || typeof allowWrites !== "boolean") throw new TypeError("Expected boolean mode flags");
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 120000) throw new TypeError("Invalid timeout");
  if (!preview && (typeof window !== "undefined" || typeof apiKey !== "string" || !/^\S+$/.test(apiKey))) {
    throw new TypeError("Live mode requires a server-side key");
  }
  return Object.freeze(Object.fromEntries(Object.entries(routes).map(([name, route]) => [name, async (...args) => {
    const request = requestFor(route, args);
    if (preview) return { preview: true, ...request };
    if (request.method !== "GET" && !allowWrites) throw new NexadlyError(0, "WRITES_DISABLED");
    let response, result;
    try {
      response = await fetch(request.url, {
        method: request.method, redirect: "error", cache: "no-store",
        headers: { Authorization: "Bearer " + apiKey, Accept: "application/json",
          ...(request.body ? { "Content-Type": "application/json" } : {}) },
        body: request.body, signal: AbortSignal.timeout(timeoutMs),
      });
      result = await response.json();
    } catch {
      throw new NexadlyError(response?.status ?? 0, response ? "INVALID_RESPONSE" : "TRANSPORT_ERROR", response?.headers.get("retry-after"));
    }
    if (!response.ok || result?.success !== true) {
      const code = result?.error?.code;
      throw new NexadlyError(response.status, typeof code === "string" && /^[A-Z0-9_]{1,80}$/.test(code) ? code : "REQUEST_FAILED", response.headers.get("retry-after"));
    }
    return result;
  }])));
}
