import { EventEmitter } from "node:events";
import { Readable } from "node:stream";
import { gzipSync } from "node:zlib";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { AiProviderKey, SecretScope } from "@nexaflow/db";
const m = vi.hoisted(() => ({ get: vi.fn(), chain: vi.fn(), key: vi.fn(), log: vi.fn(), dns: vi.fn(), https: vi.fn(), http: vi.fn(), nativeFetch: vi.fn(), response: {status: 200, headers: {} as Record<string,string>, bytes: Buffer.alloc(0)}, cfg: {} as any }));
vi.mock("node:dns/promises", () => ({ lookup: m.dns }));
vi.mock("node:https", async original => ({ ...await original<typeof import("node:https")>(), request: m.https }));
vi.mock("node:http", async original => ({ ...await original<typeof import("node:http")>(), request: m.http }));
vi.mock("./aiProviderHub.service.ts", () => ({ getProvider: m.get, resolveProviderChain: m.chain }));
vi.mock("./secretVault.service.ts", () => ({ resolveSecretValue: m.key }));
vi.mock("./aiProviderKeyLog.service.ts", () => ({ logKeyEvent: m.log, scrubDetail: (s: string) => s }));
import { testProviderConnection, chatViaHub, listProviderModels } from "./aiGateway.service.ts";
const publicIp = {address: "93.184.216.34", family: 4};
const reply = {choices: [{message: {content: "OK"}}], usage: {prompt_tokens: 2, completion_tokens: 1}};
const ctx = {scope: SecretScope.CUSTOMER, tenantId: "tenant"};
beforeEach(() => {
  vi.clearAllMocks(); m.cfg = {id: "provider", label: "Own provider", provider: AiProviderKey.CUSTOM, kind: "TEXT", baseUrl: "https://provider.example.test/v1", defaultModel: "own-model", secretId: "secret", hasKey: true};
  m.get.mockImplementation(async () => m.cfg); m.chain.mockImplementation(async () => [m.cfg]); m.key.mockResolvedValue("synthetic-own-key");
  m.dns.mockResolvedValue([publicIp]); m.response = {status: 200, headers: {"content-type": "application/json"}, bytes: Buffer.from(JSON.stringify(reply))};
  m.nativeFetch.mockImplementation(async () => new Response(m.response.bytes, {status: m.response.status, headers: m.response.headers}));
  vi.stubGlobal("fetch", m.nativeFetch);
  const transport = (url: URL, options: any, callback: (res: any) => void) => {
    const pinned = vi.fn(); options.lookup(url.hostname, {all: true}, pinned);
    expect(pinned).toHaveBeenCalledWith(null, [publicIp]);
    const outgoing = new EventEmitter() as EventEmitter & {end: (body?: string) => void};
    outgoing.end = () => { const incoming = Readable.from([m.response.bytes]) as any; incoming.statusCode = m.response.status; incoming.headers = m.response.headers; callback(incoming); };
    return outgoing;
  };
  m.https.mockImplementation(transport); m.http.mockImplementation(transport);
});
afterEach(() => vi.unstubAllGlobals());
it("legitimate own-provider connection test and ordinary Hub chat retain model, text and usage", async () => {
  expect(await testProviderConnection(ctx, "provider")).toMatchObject({ok: true, sample: "OK", model: "own-model"});
  expect(await chatViaHub(ctx, {prompt: "Hello", feature: "hub_chat"})).toMatchObject({text: "OK", model: "own-model", inputTokens: 2, outputTokens: 1});
});
it.each(["https://127.0.0.1:3001/private#", "https://[::ffff:127.0.0.1]/private#", "http://169.254.169.254/latest/meta-data/#"])("rejects private/non-HTTPS provider before a socket or native fetch: %s", async url => {
  m.cfg.baseUrl = url;
  expect(await testProviderConnection(ctx, "provider")).toMatchObject({ok: false});
  await expect(chatViaHub(ctx, {prompt: "probe", feature: "hub_chat"})).rejects.toMatchObject({statusCode: 502});
  expect(m.nativeFetch).not.toHaveBeenCalled(); expect(m.https).not.toHaveBeenCalled(); expect(m.http).not.toHaveBeenCalled();
});
it.each([SecretScope.CUSTOMER, SecretScope.PARTNER, SecretScope.PLATFORM])("private DNS destinations fail closed for %s tests and ordinary chat", async scope => {
  m.dns.mockResolvedValue([publicIp, {address: "10.0.0.5", family: 4}]);
  const actor = {scope, tenantId: scope === SecretScope.PLATFORM ? null : "tenant"};
  expect(await testProviderConnection(actor, "provider")).toMatchObject({ok: false});
  await expect(chatViaHub(actor, {prompt: "probe"})).rejects.toMatchObject({statusCode: 502});
  expect(m.nativeFetch).not.toHaveBeenCalled(); expect(m.https).not.toHaveBeenCalled();
});
it("pins the verified DNS answer and preserves ordinary request headers/body for default providers", async () => {
  m.cfg = {...m.cfg, provider: AiProviderKey.OPENAI, baseUrl: null};
  m.dns.mockResolvedValueOnce([publicIp]).mockResolvedValue([{address: "127.0.0.1", family: 4}]);
  expect(await testProviderConnection(ctx, "provider")).toMatchObject({ok: true, sample: "OK"});
  expect(m.dns).toHaveBeenCalledOnce(); expect(m.nativeFetch).not.toHaveBeenCalled();
  expect(m.https).toHaveBeenCalledWith(new URL("https://api.openai.com/v1/chat/completions"), expect.objectContaining({agent: false, rejectUnauthorized: true, method: "POST", headers: expect.objectContaining({authorization: "Bearer synthetic-own-key", "content-type": "application/json"})}), expect.any(Function));
});
it("rejects redirects without dialing the private Location", async () => {
  m.response = {status: 302, headers: {location: "http://169.254.169.254/latest/meta-data"}, bytes: Buffer.alloc(0)};
  expect(await testProviderConnection(ctx, "provider")).toMatchObject({ok: false});
  expect(m.https).toHaveBeenCalledOnce(); expect(m.dns).toHaveBeenCalledOnce(); expect(m.nativeFetch).not.toHaveBeenCalled();
});
it("rejects compressed responses exceeding the decoded limit on tests and chat", async () => {
  m.response = {status: 200, headers: {"content-encoding": "gzip"}, bytes: gzipSync("x".repeat(1024 * 1024 + 1))};
  expect(await testProviderConnection(ctx, "provider")).toMatchObject({ok: false});
  await expect(chatViaHub(ctx, {prompt: "Hello"})).rejects.toMatchObject({statusCode: 502});
  expect(m.nativeFetch).not.toHaveBeenCalled();
});
it("model discovery preserves authenticated pagination through the public transport", async () => {
  m.response.bytes = Buffer.from(JSON.stringify({data: [{id: "model-a"}]}));
  await expect(listProviderModels(ctx, AiProviderKey.OPENAI, "synthetic-own-key")).resolves.toEqual(["model-a"]);
  expect(m.nativeFetch).not.toHaveBeenCalled(); expect(m.https).toHaveBeenCalledOnce();
});
