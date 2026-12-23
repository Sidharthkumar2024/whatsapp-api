import { beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock("./flow/flowHttp", async original => ({ ...await original<typeof import("./flow/flowHttp")>(), requestPublicUrl: m.request }));
import { dispatchToGateway } from "./sms.service";
import { encryptToken } from "../lib/tokenCrypto";
const config = { provider: "GENERIC", senderId: "STUDIO", apiKey: "fixture", apiSecret: null, baseUrl: "https://gateway.example.test/sms", enabled: true };
beforeEach(() => { vi.resetAllMocks(); });
it.each([{ success: false }, { status: "rejected" }, { error: "do not expose this raw provider text" }])("does not call negative HTTP200 acknowledgement accepted (%j)", async body => {
  m.request.mockImplementation(async (_url, options) => { await options.beforeRequest(); return { status: 200, body: JSON.stringify(body) }; });
  expect(await dispatchToGateway(config, "+919900000001", "Hi")).toMatchObject({ status: "FAILED", providerMessageId: null });
});
it("requires positive acknowledgement and classifies lost/empty response as unknown", async () => {
  m.request.mockImplementation(async (_url, options) => { await options.beforeRequest(); return { status: 200, body: "{}" }; });
  expect(await dispatchToGateway(config, "+919900000001", "Hi")).toMatchObject({ status: "UNKNOWN" });
  m.request.mockImplementation(async (_url, options) => { await options.beforeRequest(); throw new Error("socket closed"); });
  expect(await dispatchToGateway(config, "+919900000001", "Hi")).toMatchObject({ status: "UNKNOWN" });
});
it("distinguishes a final guard rejection before any provider write", async () => {
  m.request.mockImplementation(async (_url, options) => { await options.beforeRequest(); throw new Error("must not reach socket"); });
  expect(await dispatchToGateway(config, "+919900000001", "Hi", async () => { throw new Error("Operator permission revoked"); })).toEqual({ status: "FAILED", providerMessageId: null, error: "Operator permission revoked" });
});
it("records gateway acceptance separately from delivery", async () => {
  m.request.mockImplementation(async (_url, options) => { await options.beforeRequest(); return { status: 202, body: JSON.stringify({ id: "provider-receipt" }) }; });
  expect(await dispatchToGateway(config, "+919900000001", "Hi")).toEqual({ status: "SENT", providerMessageId: "provider-receipt", error: null });
});
it("decrypts saved envelopes only at dispatch and fails closed on unreadable credentials", async () => {
  m.request.mockImplementation(async (_url, options) => { await options.beforeRequest(); expect(options.headers.Authorization).toBe("Bearer fixture-plain"); expect(JSON.parse(options.body).apiKey).toBe("fixture-plain"); return { status: 202, body: '{"id":"receipt"}' }; });
  expect((await dispatchToGateway({ ...config, apiKey: encryptToken("fixture-plain") }, "+919900000001", "Hi")).status).toBe("SENT");
  m.request.mockClear(); expect((await dispatchToGateway({ ...config, apiKey: "v1:unreadable" }, "+919900000001", "Hi")).status).toBe("FAILED"); expect(m.request).not.toHaveBeenCalled();
});
