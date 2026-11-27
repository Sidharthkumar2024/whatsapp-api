import { NativeCallRtc, type CallPeer, type NativeCallApi, type NativeCallPhase } from "./callRtc";
function deferred<T>() { let resolve!: (value: T) => void, reject!: (error: Error) => void; const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; }
const tick = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
function setup() {
  const local = { enabled: true, stop: jest.fn() }, remote = { enabled: true, stop: jest.fn() };
  const stream = { audioTracks: () => [local], release: jest.fn() };
  const handlers = new Map<string, Set<() => void>>();
  let connection = "connected", gathering = "complete", current = true;
  const peer: CallPeer = {
    connectionState: () => connection, gatheringState: () => gathering, answerSdp: () => "v=0\r\nm=audio 9 RTP/AVP 0\r\n", remoteTracks: () => [remote],
    addStream: jest.fn(), setOffer: jest.fn(async () => undefined), createAnswer: jest.fn(async () => undefined), close: jest.fn(),
    listen(kind, fn) { const group = handlers.get(kind) ?? new Set(); group.add(fn); handlers.set(kind, group); return () => { group.delete(fn); }; },
  };
  const api: jest.Mocked<NativeCallApi> = {
    claim: jest.fn(async () => ({ claimToken: "local-fixture-claim", offer: { type: "offer" as const, sdp: "local-fixture-offer" } })),
    preAccept: jest.fn<Promise<unknown>, [string, string]>(async () => undefined), accept: jest.fn<Promise<{ status: string }>, [string]>(async () => ({ status: "CONNECTED" })), heartbeat: jest.fn<Promise<unknown>, [string]>(async () => undefined), end: jest.fn<Promise<{ ended: boolean }>, [string]>(async () => ({ ended: true })),
  };
  const platform = { requestMicrophone: jest.fn(async (): Promise<void> => undefined), getMicrophone: jest.fn(async () => stream), peer: jest.fn(() => peer) };
  const phases: NativeCallPhase[] = [];
  const rtc = new NativeCallRtc(platform, api, [], () => current, phase => phases.push(phase));
  return { rtc, platform, api, phases, stream, local, remote, peer, setCurrent: (next: boolean) => { current = next; }, disconnect: () => { connection = "disconnected"; handlers.get("connection")?.forEach(fn => fn()); }, gathering: () => { gathering = "gathering"; } };
}
afterEach(() => { jest.useRealTimers(); });
it("keeps local and remote tracks muted until the provider confirms Connected", async () => {
  const h = setup(), accept = deferred<{ status: string }>(); h.api.accept.mockReturnValue(accept.promise);
  const answered = h.rtc.answer(); await tick();
  expect(h.api.preAccept).toHaveBeenCalledTimes(1); expect(h.api.accept).toHaveBeenCalledTimes(1);
  expect(h.local.enabled).toBe(false); expect(h.remote.enabled).toBe(false); expect(h.phases).not.toContain("connected");
  accept.resolve({ status: "CONNECTED" }); await answered;
  expect(h.local.enabled).toBe(true); expect(h.remote.enabled).toBe(true); h.rtc.mute(true); expect(h.local.enabled).toBe(false);
  expect(await h.rtc.end()).toBe(true); expect(h.local.stop).toHaveBeenCalled(); expect(h.remote.enabled).toBe(false); expect(h.stream.release).toHaveBeenCalled();
});
it("holds provider uncertainty truthfully and never replays acceptance", async () => {
  const h = setup(); h.api.accept.mockRejectedValue(new Error("Response lost")); h.api.end.mockResolvedValue({ ended: false });
  await expect(h.rtc.answer()).rejects.toThrow("Response lost");
  expect(h.phases).not.toContain("connected"); expect(h.local.stop).toHaveBeenCalled(); expect(h.api.accept).toHaveBeenCalledTimes(1);
  expect(await h.rtc.end()).toBe(false); expect(h.api.end).toHaveBeenCalledTimes(1);
});
it("cancels a delayed permission prompt without capturing audio or claiming", async () => {
  const h = setup(), permission = deferred<void>(); h.platform.requestMicrophone.mockReturnValue(permission.promise);
  const result = h.rtc.answer(); h.rtc.closeLocal(); permission.resolve();
  await expect(result).rejects.toThrow("cancelled"); expect(h.platform.getMicrophone).not.toHaveBeenCalled(); expect(h.api.claim).not.toHaveBeenCalled();
});
it("releases a microphone stream that arrives after background cancellation", async () => {
  const h = setup(), microphone = deferred<typeof h.stream>(); h.platform.getMicrophone.mockReturnValue(microphone.promise);
  const result = h.rtc.answer(); await tick(); h.rtc.closeLocal(); microphone.resolve(h.stream);
  await expect(result).rejects.toThrow("cancelled"); expect(h.local.stop).toHaveBeenCalled(); expect(h.stream.release).toHaveBeenCalled(); expect(h.api.claim).not.toHaveBeenCalled();
});
it("rejects a delayed old-account claim and never pre-accepts its media", async () => {
  const h = setup(), claim = deferred<Awaited<ReturnType<NativeCallApi["claim"]>>>(); h.api.claim.mockReturnValue(claim.promise);
  const result = h.rtc.answer(); await tick(); h.setCurrent(false); h.rtc.closeLocal(); claim.resolve({ claimToken: "old-claim", offer: { type: "offer", sdp: "fixture" } });
  await expect(result).rejects.toThrow("cancelled"); expect(h.api.preAccept).not.toHaveBeenCalled(); expect(h.local.stop).toHaveBeenCalled();
});
it("stops microphone synchronously on peer disconnect before network cleanup finishes", async () => {
  const h = setup(), ending = deferred<{ ended: boolean }>(); await h.rtc.answer(); h.api.end.mockReturnValue(ending.promise);
  h.disconnect(); expect(h.local.stop).toHaveBeenCalled(); expect(h.remote.enabled).toBe(false); expect(h.phases.at(-1)).toBe("ended");
  ending.resolve({ ended: false }); expect(await h.rtc.end()).toBe(false);
});
it("cancels the gathering wait and releases its pending listener/timer", async () => {
  jest.useFakeTimers(); const h = setup(); h.gathering(); const result = h.rtc.answer(); await tick();
  h.rtc.closeLocal(); await expect(result).rejects.toThrow("cancelled"); expect(h.api.preAccept).not.toHaveBeenCalled(); expect(jest.getTimerCount()).toBe(0);
});
it("does not turn an unconfirmed status into Connected", async () => {
  const h = setup(); h.api.accept.mockResolvedValue({ status: "ACCEPTING" });
  await expect(h.rtc.answer()).rejects.toThrow("Meta did not confirm"); expect(h.phases).not.toContain("connected"); expect(h.local.stop).toHaveBeenCalled();
});
it("does not capture media or claim a call after microphone permission denial", async () => {
  const h = setup(); h.platform.requestMicrophone.mockRejectedValue(new Error("permission denied"));
  await expect(h.rtc.answer()).rejects.toThrow("permission denied"); expect(h.platform.getMicrophone).not.toHaveBeenCalled(); expect(h.api.claim).not.toHaveBeenCalled();
});
