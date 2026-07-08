import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Fake node-redis client: one shared instance backs both pub and its
// duplicate() (the subscriber). Records publishes and per-channel listeners.
const state = vi.hoisted(() => ({
  published: [] as Array<{ channel: string; msg: string }>,
  subs: new Map<string, (raw: string) => void>(),
}));

function makeClient() {
  const client: Record<string, unknown> = {
    on: () => client,
    connect: vi.fn().mockResolvedValue(undefined),
    quit: vi.fn().mockResolvedValue(undefined),
    duplicate: () => client, // pub.duplicate() returns the same fake
    publish: vi.fn(async (channel: string, msg: string) => {
      state.published.push({ channel, msg });
      const cb = state.subs.get(channel);
      if (cb) cb(msg); // deliver in-process for the test
      return 1;
    }),
    subscribe: vi.fn(async (channel: string, cb: (raw: string) => void) => {
      state.subs.set(channel, cb);
    }),
    unsubscribe: vi.fn(async (channel: string) => {
      state.subs.delete(channel);
    }),
  };
  return client;
}

vi.mock("redis", () => ({ createClient: () => makeClient() }));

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
});
afterEach(async () => {
  await closeWebchatStream();
});

describe("webchatChannel", () => {
  it("namespaces by tenant + session", () => {
    expect(webchatChannel("t1", "sess-9")).toBe("nxwebchat:t1:sess-9");
  });
});

describe("publish/subscribe", () => {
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
