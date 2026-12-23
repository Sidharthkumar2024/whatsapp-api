import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Fake node-redis client: one shared instance backs both pub and its
// duplicate() (the subscriber). Records publishes and per-channel listeners.
const state = vi.hoisted(() => ({
  published: [] as Array<{ channel: string; msg: string }>,
  subs: new Map<string, (raw: string) => void>(),
  connectGate: null as Promise<void> | null,
  publishGate: null as Promise<void> | null,
  subscribeGate: null as Promise<void> | null,
  subscriptions: 0,
  connects: 0,
  disconnects: 0,
  configurations: [] as unknown[],
}));

function makeClient() {
  const client: Record<string, unknown> = {
    on: () => client,
    isOpen: false,
    isReady: false,
    connect: vi.fn(async () => {
      state.connects += 1; client.isOpen = true;
      if (state.connectGate) await state.connectGate;
      client.isReady = true;
    }),
    disconnect: vi.fn(async () => {
      state.disconnects += 1; client.isOpen = false; client.isReady = false;
    }),
    quit: vi.fn().mockResolvedValue(undefined),
    duplicate: () => makeClient(),
    publish: vi.fn(async (channel: string, msg: string) => {
      if (state.publishGate) await state.publishGate;
      state.published.push({ channel, msg });
      const cb = state.subs.get(channel);
      if (cb) cb(msg); // deliver in-process for the test
      return 1;
    }),
    subscribe: vi.fn(async (channel: string, cb: (raw: string) => void) => {
      state.subscriptions += 1;
      if (state.subscribeGate) await state.subscribeGate;
      state.subs.set(channel, cb);
    }),
    unsubscribe: vi.fn(async (channel: string) => {
      state.subs.delete(channel);
    }),
  };
  return client;
}

vi.mock("redis", () => ({ createClient: (config: unknown) => { state.configurations.push(config); return makeClient(); } }));

import {
  webchatChannel,
  publishWebchatMessage,
  publishWebchatTyping,
  subscribeWebchat,
  closeWebchatStream,
} from "./webchatStream.service";

beforeEach(() => {
  state.published = [];
  state.subs.clear();
  state.connectGate = null; state.publishGate = null; state.subscribeGate = null; state.subscriptions = 0; state.connects = 0; state.disconnects = 0; state.configurations = [];
});
afterEach(async () => {
  await closeWebchatStream();
  vi.useRealTimers();
});

describe("webchatChannel", () => {
  it("namespaces by tenant + session", () => {
    expect(webchatChannel("t1", "sess-9")).toBe("nxwebchat:t1:sess-9");
  });
});

describe("publish/subscribe", () => {
  it("shares pending subscription registration and rejects both listeners if Redis rejects it", async () => {
    let reject!: (error: Error) => void;
    state.subscribeGate = new Promise<void>((_, fail) => { reject = fail; });
    const first = subscribeWebchat("t1", "s1", () => undefined).then(() => "registered", () => "failed");
    const second = subscribeWebchat("t1", "s1", () => undefined).then(() => "registered", () => "failed");
    await vi.waitFor(() => expect(state.subscriptions).toBe(1));
    reject(new Error("Redis unavailable"));
    expect(await Promise.all([first, second])).toEqual(["failed", "failed"]);
    state.subscribeGate = null;
    const got: string[] = [];
    const off = await subscribeWebchat("t1", "s1", raw => got.push(raw));
    await publishWebchatMessage("t1", "s1", { id: "next", from: "business", text: "Recovered", at: new Date() });
    expect(got).toHaveLength(1); await off();
  });
  it("shares one bounded connection attempt across concurrent publishes", async () => {
    let release!: () => void;
    state.connectGate = new Promise<void>(resolve => { release = resolve; });
    const messages = ["one", "two"].map(id => publishWebchatMessage("t1", "s1", { id, from: "business", text: id, at: new Date() }));
    expect(state.connects).toBe(2);
    release(); await Promise.all(messages);
    expect(state.published).toHaveLength(2);
    expect(state.configurations).toEqual([expect.objectContaining({ disableOfflineQueue: true, socket: { connectTimeout: 1500, reconnectStrategy: false } })]);
  });

  it("returns to polling after a hanging Redis connection and permits a later fresh attempt", async () => {
    vi.useFakeTimers();
    let release!: () => void;
    state.connectGate = new Promise<void>(resolve => { release = resolve; });
    const pending = publishWebchatMessage("t1", "s1", { id: "blocked", from: "business", text: "one", at: new Date() });
    await vi.advanceTimersByTimeAsync(1501); await pending;
    expect(state.published).toHaveLength(0); expect(state.disconnects).toBe(2);
    state.connectGate = null;
    await publishWebchatMessage("t1", "s1", { id: "recovered", from: "business", text: "two", at: new Date() });
    release(); await Promise.resolve();
    expect(state.connects).toBe(4); expect(state.published.map(row => JSON.parse(row.msg).id)).toEqual(["recovered"]);
  });

  it("does not resurrect a stream or publish after shutdown during connection", async () => {
    let release!: () => void;
    state.connectGate = new Promise<void>(resolve => { release = resolve; });
    const pending = publishWebchatMessage("t1", "s1", { id: "stopped", from: "business", text: "one", at: new Date() });
    await closeWebchatStream(); release(); await pending;
    expect(state.published).toHaveLength(0);
    state.connectGate = null;
    await publishWebchatMessage("t1", "s1", { id: "next", from: "business", text: "two", at: new Date() });
    expect(state.published).toHaveLength(1);
  });

  it("bounds a stalled publish and restores existing listener subscriptions on recovery", async () => {
    vi.useFakeTimers();
    const got: string[] = [];
    const unsubscribe = await subscribeWebchat("t1", "s1", raw => got.push(raw));
    state.publishGate = new Promise<void>(() => undefined);
    const pending = publishWebchatMessage("t1", "s1", { id: "blocked", from: "business", text: "one", at: new Date() });
    await vi.advanceTimersByTimeAsync(1501); await pending;
    state.publishGate = null;
    await publishWebchatMessage("t1", "s1", { id: "next", from: "business", text: "two", at: new Date() });
    expect(got.map(raw => JSON.parse(raw).id)).toEqual(["next"]);
    await unsubscribe();
  });

  it("rejects a stalled SSE subscription so its API can use polling", async () => {
    vi.useFakeTimers();
    state.connectGate = new Promise<void>(() => undefined);
    const result = subscribeWebchat("t1", "s1", () => undefined).then(() => "subscribed", () => "unavailable");
    await vi.advanceTimersByTimeAsync(1501);
    expect(await result).toBe("unavailable");
  });
  it("publishes a JSON message with an ISO timestamp", async () => {
    await publishWebchatMessage("t1", "s1", {
      id: "m1",
      from: "business",
      text: "hi",
      at: "2026-01-01T00:00:00.000Z",
    });
    expect(state.published).toHaveLength(1);
    expect(state.published[0].channel).toBe("nxwebchat:t1:s1");
    const parsed = JSON.parse(state.published[0].msg);
    expect(parsed).toMatchObject({ id: "m1", from: "business", text: "hi" });
    expect(parsed.at).toBe("2026-01-01T00:00:00.000Z");
  });

  it("delivers a published message to a subscriber", async () => {
    const got: string[] = [];
    const unsub = await subscribeWebchat("t1", "s1", (raw) => got.push(raw));
    await publishWebchatMessage("t1", "s1", {
      id: "m2",
      from: "business",
      text: "yo",
      at: new Date("2026-01-01"),
    });
    expect(got).toHaveLength(1);
    expect(JSON.parse(got[0])).toMatchObject({ id: "m2", text: "yo" });
    await unsub();
  });

  it("publishes a typing ping as a type-only event (no id)", async () => {
    const got: string[] = [];
    const unsub = await subscribeWebchat("t1", "s1", (raw) => got.push(raw));
    await publishWebchatTyping("t1", "s1");
    expect(got).toHaveLength(1);
    expect(JSON.parse(got[0])).toEqual({ type: "typing" });
    await unsub();
  });

  it("fans out one Redis subscription to multiple listeners", async () => {
    const a: string[] = [];
    const b: string[] = [];
    const ua = await subscribeWebchat("t1", "s1", (r) => a.push(r));
    const ub = await subscribeWebchat("t1", "s1", (r) => b.push(r));
    await publishWebchatMessage("t1", "s1", { id: "m3", from: "business", text: "x", at: new Date() });
    expect(a).toHaveLength(1);
    expect(b).toHaveLength(1);
    // Removing one listener keeps the channel alive for the other.
    await ua();
    await publishWebchatMessage("t1", "s1", { id: "m4", from: "business", text: "y", at: new Date() });
    expect(a).toHaveLength(1);
    expect(b).toHaveLength(2);
    await ub();
  });
});
