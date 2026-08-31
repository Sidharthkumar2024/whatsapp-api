import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  flushQueuedMessages,
  listQueuedMessages,
  queueTextMessage,
} from "./outbox";

jest.mock(
  "@react-native-async-storage/async-storage",
  () => jest.requireActual("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);

beforeEach(async () => {
  await AsyncStorage.clear();
});

it("keeps queued messages isolated by tenant and conversation", async () => {
  await queueTextMessage({ tenantId: "tenant-a", conversationId: "chat-1", body: " First " });
  await queueTextMessage({ tenantId: "tenant-a", conversationId: "chat-2", body: "Second" });
  await queueTextMessage({ tenantId: "tenant-b", conversationId: "chat-1", body: "Other tenant" });

  const messages = await listQueuedMessages("tenant-a", "chat-1");
  expect(messages).toHaveLength(1);
  expect(messages[0]).toMatchObject({
    tenantId: "tenant-a",
    conversationId: "chat-1",
    body: "First",
  });
});

it("removes successful sends and retains failed sends for retry", async () => {
  await queueTextMessage({ tenantId: "tenant-a", conversationId: "chat-ok", body: "Send me" });
  await queueTextMessage({ tenantId: "tenant-a", conversationId: "chat-fail", body: "Retry me" });
  await queueTextMessage({ tenantId: "tenant-b", conversationId: "chat-other", body: "Leave me" });

  const result = await flushQueuedMessages({
    tenantId: "tenant-a",
    send: async (item) => {
      if (item.conversationId === "chat-fail") throw new Error("offline");
    },
  });

  expect(result).toEqual({ sent: 1, remaining: 1 });
  expect(await listQueuedMessages("tenant-a")).toHaveLength(1);
  expect(await listQueuedMessages("tenant-b")).toHaveLength(1);
});

it("deduplicates concurrent reconnect flushes for the same tenant", async () => {
  await queueTextMessage({ tenantId: "tenant-a", conversationId: "chat-1", body: "Once" });
  const sent: string[] = [];
  const send = async (item: { id: string }) => {
    await Promise.resolve();
    sent.push(item.id);
  };

  const [first, second] = await Promise.all([
    flushQueuedMessages({ tenantId: "tenant-a", send }),
    flushQueuedMessages({ tenantId: "tenant-a", send }),
  ]);

  expect(first).toEqual({ sent: 1, remaining: 0 });
  expect(second).toEqual(first);
  expect(sent).toHaveLength(1);
});

it("preserves reply context while a message waits offline", async () => {
  await queueTextMessage({
    tenantId: "tenant-a",
    conversationId: "chat-1",
    body: "Reply later",
    replyToMessageId: "message-1",
  });

  expect(await listQueuedMessages("tenant-a", "chat-1")).toEqual([
    expect.objectContaining({ replyToMessageId: "message-1" }),
  ]);
});
