import AsyncStorage from "@react-native-async-storage/async-storage";
import { cancelQueuedMessage, flushQueuedMessages, listQueuedMessages, OUTBOX_CAPACITY, OutboxNotSentError, queueTextMessage, retryQueuedMessage } from "./outbox";

jest.mock("@react-native-async-storage/async-storage", () => jest.requireActual("@react-native-async-storage/async-storage/jest/async-storage-mock"));
const a = { tenantId: "tenant-a", userId: "user-a" };
const colleague = { tenantId: "tenant-a", userId: "user-b" };
const b = { tenantId: "tenant-b", userId: "user-a" };
const current = () => true;
const draft = (body: string, conversationId = "chat-1") => ({ ...a, conversationId, body });
function deferred() { let resolve!: () => void; const promise = new Promise<void>(done => { resolve = done; }); return { promise, resolve }; }
beforeEach(async () => { await AsyncStorage.clear(); });

it("isolates bodies and cancellation by tenant, user and conversation", async () => {
  const own = await queueTextMessage(draft(" Own "));
  await queueTextMessage({ ...colleague, conversationId: "chat-1", body: "Colleague" });
  await queueTextMessage({ ...b, conversationId: "chat-1", body: "Other tenant" });
  await queueTextMessage(draft("Other chat", "chat-2"));
  expect(await listQueuedMessages(a, "chat-1")).toEqual([expect.objectContaining({ body: "Own", state: "queued" })]);
  await expect(cancelQueuedMessage(colleague, "chat-1", own.id)).rejects.toThrow("not available");
  await expect(cancelQueuedMessage(a, "chat-2", own.id)).rejects.toThrow("not available");
  expect(await listQueuedMessages(a)).toHaveLength(2);
});

it("serializes simultaneous enqueues instead of losing snapshot updates", async () => {
  await Promise.all(Array.from({ length: 35 }, (_, index) => queueTextMessage(draft(`Message ${index}`))));
  const saved = await listQueuedMessages(a);
  expect(saved).toHaveLength(35);
  expect(new Set(saved.map(row => row.body)).size).toBe(35);
});

it("allows enqueue during network flush and keeps both accounts' appended drafts", async () => {
  const first = await queueTextMessage(draft("First"));
  const started = deferred(); const release = deferred();
  const sent: string[] = [];
  const flush = flushQueuedMessages({ ...a, isCurrent: current, send: async item => {
    sent.push(item.id); if (item.id === first.id) { started.resolve(); await release.promise; }
  } });
  await started.promise;
  const second = await queueTextMessage(draft("Queued while sending"));
  await queueTextMessage({ ...b, conversationId: "chat-2", body: "Keep other account" });
  release.resolve();
  expect(await flush).toEqual({ sent: 2, remaining: 0 });
  expect(sent).toEqual([first.id, second.id]);
  expect(await listQueuedMessages(b)).toHaveLength(1);
});

it("rejects message101 without silently trimming older rows or another account", async () => {
  for (let i = 0; i < OUTBOX_CAPACITY; i++) await queueTextMessage(draft(`Message ${i}`));
  await expect(queueTextMessage(draft("Do not discard anything"))).rejects.toThrow("outbox is full");
  expect((await listQueuedMessages(a)).map(row => row.body)).toEqual(Array.from({ length: 100 }, (_, i) => `Message ${i}`));
  await queueTextMessage({ ...colleague, conversationId: "chat-1", body: "My own capacity" });
  expect(await listQueuedMessages(colleague)).toHaveLength(1);
});

it("persists an attempt before HTTP, holds response loss and never automatically replays", async () => {
  const row = await queueTextMessage(draft("Accepted, but response lost"));
  const send = jest.fn(async () => {
    expect(JSON.parse((await AsyncStorage.getItem("nexaflow_mobile_outbox_v1"))!)[0].state).toBe("sending");
    throw new Error("Connection lost after submission");
  });
  expect(await flushQueuedMessages({ ...a, isCurrent: current, send })).toEqual({ sent: 0, remaining: 1 });
  expect(await listQueuedMessages(a)).toEqual([expect.objectContaining({ id: row.id, state: "held", lastError: "Connection lost after submission" })]);
  await flushQueuedMessages({ ...a, isCurrent: current, send });
  expect(send).toHaveBeenCalledTimes(1);
  const explicitSend = jest.fn(async () => undefined);
  expect(await retryQueuedMessage({ ...a, conversationId: "chat-1", id: row.id, reviewed: true, isCurrent: current, send: explicitSend })).toBe(true);
  expect(explicitSend).toHaveBeenCalledTimes(1);
  expect(await listQueuedMessages(a)).toEqual([]);
});

it("recovers a process-interrupted attempt as held rather than sending it on relaunch", async () => {
  const row = await queueTextMessage(draft("Interrupted"));
  await AsyncStorage.setItem("nexaflow_mobile_outbox_v1", JSON.stringify([{ ...row, state: "sending" }]));
  const send = jest.fn(async () => undefined);
  expect((await listQueuedMessages(a))[0].state).toBe("held");
  expect(await flushQueuedMessages({ ...a, isCurrent: current, send })).toEqual({ sent: 0, remaining: 1 });
  expect(send).not.toHaveBeenCalled();
});

it("keeps later texts in the same conversation behind an unconfirmed send", async () => {
  await queueTextMessage(draft("First")); await queueTextMessage(draft("Second"));
  await queueTextMessage(draft("Independent", "chat-2"));
  const sent: string[] = [];
  await flushQueuedMessages({ ...a, isCurrent: current, send: async item => { sent.push(item.body); if (item.body === "First") throw new Error("Unconfirmed"); } });
  expect(sent).toEqual(["First", "Independent"]);
  expect((await listQueuedMessages(a)).map(row => [row.body, row.state])).toEqual([["First", "held"], ["Second", "queued"]]);
});

it("deduplicates concurrent reconnect flushes for the same account", async () => {
  await queueTextMessage(draft("Once"));
  const send = jest.fn(async () => { await Promise.resolve(); });
  const results = await Promise.all([flushQueuedMessages({ ...a, isCurrent: current, send }), flushQueuedMessages({ ...a, isCurrent: current, send })]);
  expect(results).toEqual([{ sent: 1, remaining: 0 }, { sent: 1, remaining: 0 }]);
  expect(send).toHaveBeenCalledTimes(1);
});

it("stops an old account flush when the signed-in account changes", async () => {
  await queueTextMessage(draft("Already submitting")); await queueTextMessage(draft("Do not dispatch"));
  let isA = true;
  const send = jest.fn(async () => { isA = false; });
  expect(await flushQueuedMessages({ ...a, isCurrent: () => isA, send })).toEqual({ sent: 1, remaining: 1 });
  expect(send).toHaveBeenCalledTimes(1);
  const wrongAccountSend = jest.fn(async () => undefined);
  await flushQueuedMessages({ ...colleague, isCurrent: current, send: wrongAccountSend });
  expect(wrongAccountSend).not.toHaveBeenCalled();
  expect((await listQueuedMessages(a))[0].body).toBe("Do not dispatch");
});

it("retains a provably undispatched account-change draft without a false sent state", async () => {
  await queueTextMessage(draft("Not submitted"));
  const result = await flushQueuedMessages({ ...a, isCurrent: current, send: async () => { throw new OutboxNotSentError("Account changed before submission"); } });
  expect(result).toEqual({ sent: 0, remaining: 1 });
  expect((await listQueuedMessages(a))[0].state).toBe("queued");
});

it("preserves but hides ownerless legacy rows and never adopts them on sign-in", async () => {
  const legacy = { id: "legacy", tenantId: a.tenantId, conversationId: "chat-1", body: "Private old account", createdAt: new Date().toISOString() };
  await AsyncStorage.setItem("nexaflow_mobile_outbox_v1", JSON.stringify([legacy]));
  const send = jest.fn(async () => undefined);
  expect(await listQueuedMessages(a)).toEqual([]);
  expect(await listQueuedMessages(colleague)).toEqual([]);
  await flushQueuedMessages({ ...a, isCurrent: current, send });
  await queueTextMessage(draft("New owned draft"));
  expect(send).not.toHaveBeenCalled();
  expect(JSON.parse((await AsyncStorage.getItem("nexaflow_mobile_outbox_v1"))!)).toContainEqual(expect.objectContaining({ id: "legacy", body: legacy.body }));
});

it("preserves storage on corrupt data and does not send when attempt persistence fails", async () => {
  await AsyncStorage.setItem("nexaflow_mobile_outbox_v1", "not-json");
  await expect(queueTextMessage(draft("Keep composer"))).rejects.toThrow("have not been changed");
  expect(await AsyncStorage.getItem("nexaflow_mobile_outbox_v1")).toBe("not-json");
  await AsyncStorage.clear(); await queueTextMessage({ ...draft("Reply later"), replyToMessageId: "message-1" });
  const failure = jest.spyOn(AsyncStorage, "setItem").mockRejectedValueOnce(new Error("Device storage full"));
  const send = jest.fn(async () => undefined);
  await expect(flushQueuedMessages({ ...a, isCurrent: current, send })).rejects.toThrow("Device storage full");
  expect(send).not.toHaveBeenCalled(); failure.mockRestore();
  expect((await listQueuedMessages(a))[0]).toMatchObject({ state: "queued", replyToMessageId: "message-1" });
});
