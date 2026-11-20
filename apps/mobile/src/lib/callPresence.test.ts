import { canAnswerNativeCall, newCallPanelId, queueCallPresence, removeCallPresence, shouldRingNativeCall } from "./callPresence";
import { callTokenClaims, type CallAccount } from "./callAccount";
jest.mock("./api", () => ({ API_BASE: "https://example.test" }));
jest.mock("./callAccount", () => ({ callTokenClaims: jest.fn() }));
const account: CallAccount = { key: "tenant:user:AGENT", tenantId: "tenant", userId: "user", role: "AGENT" };
beforeEach(() => { jest.clearAllMocks(); jest.mocked(callTokenClaims).mockReturnValue({ account, expiresAt: Date.now() + 60_000 }); });
it("uses a per-session non-secret UUID presence identifier", () => { expect(newCallPanelId()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/); });
it("respects routing/hours/notification denials while retaining old-core field compatibility", () => {
  const call = { status: "RINGING", expiresAt: new Date(Date.now() + 60_000).toISOString() };
  expect(shouldRingNativeCall(call, Date.now())).toBe(true);
  expect(shouldRingNativeCall({ ...call, answerAvailable: false }, Date.now())).toBe(false);
  expect(shouldRingNativeCall({ ...call, ringForMe: false }, Date.now())).toBe(false);
  expect(shouldRingNativeCall({ ...call, status: "CONNECTED" }, Date.now())).toBe(false);
  expect(shouldRingNativeCall(call, Date.now() + 120_000)).toBe(false);
});
it("keeps a muted panel's incoming call manually answerable without automatic ringing", () => {
  const call = { status: "RINGING", expiresAt: new Date(Date.now() + 60_000).toISOString(), ringForMe: false };
  expect(canAnswerNativeCall(call, Date.now())).toBe(true);
  expect(shouldRingNativeCall(call, Date.now())).toBe(false);
  expect(canAnswerNativeCall({ ...call, answerAvailable: false }, Date.now())).toBe(false);
  expect(canAnswerNativeCall(call, Date.now() + 120_000)).toBe(false);
});
it("pins cleanup to the captured member and only sends ready:false without cookies", async () => {
  const fetcher = jest.spyOn(globalThis, "fetch").mockResolvedValue({ ok: true } as Response);
  await removeCallPresence(account, "panel-id", "captured-A");
  expect(fetcher).toHaveBeenCalledWith("https://example.test/api/v1/whatsapp-calls/panel-presence", expect.objectContaining({ credentials: "omit", headers: { Authorization: "Bearer captured-A", "Content-Type": "application/json" }, body: JSON.stringify({ panelId: "panel-id", ready: false }) })); fetcher.mockRestore();
});
it("will not clear readiness using a different account's bearer", async () => {
  jest.mocked(callTokenClaims).mockReturnValue({ account: { ...account, key: "other" }, expiresAt: Date.now() + 60_000 });
  const fetcher = jest.spyOn(globalThis, "fetch"); await removeCallPresence(account, "other-panel", "B-token"); expect(fetcher).not.toHaveBeenCalled(); fetcher.mockRestore();
});
it("orders cleanup after an in-flight ready heartbeat", async () => {
  let finish!: () => void, started!: () => void; const entered = new Promise<void>(resolve => { started = resolve; });
  const ready = queueCallPresence("ordered-panel", () => new Promise<void>(resolve => { finish = resolve; started(); })); await entered;
  const fetcher = jest.spyOn(globalThis, "fetch").mockResolvedValue({ ok: true } as Response);
  const clearing = removeCallPresence(account, "ordered-panel", "captured-A"); await Promise.resolve(); expect(fetcher).not.toHaveBeenCalled();
  finish(); await ready; await clearing; expect(fetcher).toHaveBeenCalledTimes(1); fetcher.mockRestore();
});
