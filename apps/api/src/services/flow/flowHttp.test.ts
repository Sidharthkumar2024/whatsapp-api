import { createServer, type Server } from "node:http";
import { gzipSync } from "node:zlib";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { requestFlowUrl } from "./flowHttp";

const mocks = vi.hoisted(() => ({ lookup: vi.fn(), http: vi.fn(), https: vi.fn() }));
vi.mock("node:dns/promises", () => ({ lookup: mocks.lookup }));
vi.mock("node:http", async (original) => ({ ...await original<typeof import("node:http")>(), request: mocks.http }));
vi.mock("node:https", async (original) => ({ ...await original<typeof import("node:https")>(), request: mocks.https }));

let server: Server;
let origin: string;
const paths: string[] = [];
const publicAddress = { address: "93.184.216.34", family: 4 };

beforeAll(async () => {
  server = createServer(async (request, response) => {
    paths.push(request.url!);
    if (request.url === "/redirect") {
      response.writeHead(307, { Location: `${origin}/private` }).end("do not use");
      return;
    }
    if (request.url === "/oversized") {
      response.writeHead(200, { "Content-Encoding": "gzip" }).end(gzipSync("x".repeat(1024 * 1024 + 1)));
      return;
    }
    if (request.url === "/slow") return;
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk);
    response.writeHead(422, { "Content-Type": "application/json", "Content-Encoding": "gzip" });
    response.end(gzipSync(JSON.stringify({ method: request.method, body: Buffer.concat(chunks).toString(), header: request.headers["x-test"] })));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Loopback HTTP fixture failed to start.");
  origin = `http://127.0.0.1:${address.port}`;

  const { request } = await vi.importActual<typeof import("node:http")>("node:http");
  function runLoopbackFixture(url: URL, options: import("node:http").RequestOptions, callback: (response: import("node:http").IncomingMessage) => void) {
    expect(options.lookup).toBeTypeOf("function");
    const connectedAddress = vi.fn();
    options.lookup!(url.hostname, { all: true }, connectedAddress);
    expect(connectedAddress).toHaveBeenCalledWith(null, [publicAddress]);
    // Keep test traffic local after asserting the exact production dial options.
    return request(`${origin}${url.pathname}${url.search}`, { ...options, lookup: undefined }, callback);
  }
  mocks.http.mockImplementation(runLoopbackFixture);
  mocks.https.mockImplementation(runLoopbackFixture);
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

beforeEach(() => {
  paths.length = 0;
  mocks.http.mockClear();
  mocks.https.mockClear();
  mocks.lookup.mockReset().mockResolvedValueOnce([publicAddress]).mockResolvedValue([{ address: "127.0.0.1", family: 4 }]);
});

function options(overrides: Partial<Parameters<typeof requestFlowUrl>[1]> = {}) {
  return { method: "GET", headers: {}, signal: AbortSignal.timeout(2000), ...overrides };
}

describe("flow HTTP requests", () => {
  it("rechecks a claim once after DNS and before opening a request or writing body bytes", async () => {
    const guard = vi.fn(async () => { expect(mocks.lookup).toHaveBeenCalledOnce(); expect(mocks.http).not.toHaveBeenCalled(); expect(paths).toEqual([]); });
    const result = await requestFlowUrl("http://public.example.test/echo", options({ method: "POST", body: "guarded payload", beforeRequest: guard }));
    expect(guard).toHaveBeenCalledOnce();
    expect(result.body).toContain("guarded payload");
  });
  it("opens no socket when the final pre-write claim check fails", async () => {
    await expect(requestFlowUrl("http://public.example.test/echo", options({ method: "POST", body: "must not send", beforeRequest: async () => { throw new Error("Claim revoked"); } }))).rejects.toThrow("Claim revoked");
    expect(mocks.http).not.toHaveBeenCalled(); expect(paths).toEqual([]);
  });
  it("rejects a private destination before running the optional final guard", async () => {
    mocks.lookup.mockReset().mockResolvedValue([{ address: "127.0.0.1", family: 4 }]);
    const guard = vi.fn();
    await expect(requestFlowUrl("http://public.example.test/echo", options({ beforeRequest: guard }))).rejects.toThrow(/public IP/i);
    expect(guard).not.toHaveBeenCalled(); expect(mocks.http).not.toHaveBeenCalled();
  });
  it.each(["http", "https"])("keeps the verified %s address pinned and preserves an ordinary response", async (scheme) => {
    const result = await requestFlowUrl(`${scheme}://public.example.test/echo`, options({
      method: "PATCH", headers: { "X-Test": "configured", Host: "localhost", "Content-Length": "1000" }, body: '{"name":"Nexa"}',
    }));

    expect(mocks.lookup).toHaveBeenCalledOnce();
    expect(mocks.lookup).toHaveBeenCalledWith("public.example.test", { all: true });
    const transport = scheme === "https" ? mocks.https : mocks.http;
    expect(transport).toHaveBeenCalledWith(new URL(`${scheme}://public.example.test/echo`), expect.objectContaining({
      agent: false, rejectUnauthorized: true, headers: expect.objectContaining({ "x-test": "configured", "content-length": "15" }),
    }), expect.any(Function));
    expect(transport.mock.calls[0][1].headers.host).toBeUndefined();
    expect(result).toEqual({ status: 422, contentType: "application/json", body: JSON.stringify({ method: "PATCH", body: '{"name":"Nexa"}', header: "configured" }) });
  });

  it("rejects a redirect before requesting its private target", async () => {
    await expect(requestFlowUrl("http://public.example.test/redirect", options())).rejects.toThrow(/redirects are not allowed/i);
    expect(paths).toEqual(["/redirect"]);
    expect(mocks.http).toHaveBeenCalledOnce();
  });

  it("rejects a DNS answer containing a private address before opening a connection", async () => {
    mocks.lookup.mockReset().mockResolvedValue([publicAddress, { address: "127.0.0.1", family: 4 }]);
    await expect(requestFlowUrl("http://public.example.test/echo", options())).rejects.toThrow(/only to public IP/i);
    expect(mocks.http).not.toHaveBeenCalled();
  });

  it("drops a compressed body that exceeds the decoded response limit", async () => {
    await expect(requestFlowUrl("http://public.example.test/oversized", options())).resolves.toMatchObject({ status: 200, body: null });
  });

  it("aborts a request that has not returned headers before the deadline", async () => {
    await expect(requestFlowUrl("http://public.example.test/slow", options({ signal: AbortSignal.timeout(50) }))).rejects.toThrow(/aborted/i);
  });
});
