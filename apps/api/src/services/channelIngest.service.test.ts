import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  contactUpsert: vi.fn(),
  convFindFirst: vi.fn(),
  convCreate: vi.fn(),
  convUpdate: vi.fn(),
  msgCreate: vi.fn(),
  pickNextAgent: vi.fn(),
  emitToConversation: vi.fn(),
}));

vi.mock("@nexaflow/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@nexaflow/db")>();
  return {
    ...actual,
    prisma: {
      contact: { upsert: mocks.contactUpsert },
      conversation: {
        findFirst: mocks.convFindFirst,
        create: mocks.convCreate,
        update: mocks.convUpdate,
      },
      message: { create: mocks.msgCreate },
    },
  };
});
vi.mock("../lib/realtime", () => ({
  emitToConversation: mocks.emitToConversation,
}));
vi.mock("./routing.service", () => ({ pickNextAgent: mocks.pickNextAgent }));

import { ConversationChannel } from "@nexaflow/db";
import {
  ingestInboundChannelMessage,
  channelContactKey,
} from "./channelIngest.service";

beforeEach(() => {
  Object.values(mocks).forEach((m) => (m as ReturnType<typeof vi.fn>).mockReset());
  mocks.contactUpsert.mockResolvedValue({ id: "c1" });
  mocks.convFindFirst.mockResolvedValue(null);
  mocks.convCreate.mockResolvedValue({ id: "conv1" });
  mocks.convUpdate.mockResolvedValue({ id: "existing" });
  mocks.msgCreate.mockResolvedValue({ id: "m1" });
  mocks.pickNextAgent.mockResolvedValue(null);
});

describe("channelContactKey", () => {
  it("namespaces the external id by lowercased channel", () => {
    expect(channelContactKey(ConversationChannel.WEBCHAT, "sess-9")).toBe("webchat:sess-9");
    expect(channelContactKey(ConversationChannel.INSTAGRAM, "psid1")).toBe("instagram:psid1");
  });
});

describe("ingestInboundChannelMessage", () => {
  it("refuses the WHATSAPP channel (it has its own path)", async () => {
    await expect(
      ingestInboundChannelMessage({
        tenantId: "t1",
        channel: ConversationChannel.WHATSAPP,
        externalId: "x",
        text: "hi",
      }),
    ).rejects.toThrow(/WhatsApp/);
  });

  it("creates a channel-tagged contact + conversation + message and emits", async () => {
    const r = await ingestInboundChannelMessage({
      tenantId: "t1",
      channel: ConversationChannel.WEBCHAT,
      externalId: "sess-9",
      displayName: "Visitor A",
      text: "Hello there",
    });

    expect(r).toEqual({ conversationId: "conv1", contactId: "c1", messageId: "m1" });

    // Contact upserted with the synthetic key + channel tag.
    const upsertArg = mocks.contactUpsert.mock.calls[0][0];
    expect(upsertArg.where.tenantId_phoneNumber.phoneNumber).toBe("webchat:sess-9");
    expect(upsertArg.create.channel).toBe(ConversationChannel.WEBCHAT);
    expect(upsertArg.create.source).toBe(ConversationChannel.WEBCHAT);

    // Conversation created with channel + channelUserId.
    const convArg = mocks.convCreate.mock.calls[0][0];
    expect(convArg.data.channel).toBe(ConversationChannel.WEBCHAT);
    expect(convArg.data.channelUserId).toBe("sess-9");

    // Inbound message persisted.
    const msgArg = mocks.msgCreate.mock.calls[0][0];
    expect(msgArg.data.direction).toBe("INBOUND");
    expect(msgArg.data.content).toBe("Hello there");

    // Realtime emitted for the live inbox.
    expect(mocks.emitToConversation).toHaveBeenCalledWith(
      "t1",
      "conv1",
      "message:received",
      { conversationId: "conv1", messageId: "m1" },
    );
    expect(mocks.emitToConversation).toHaveBeenCalledWith(
      "t1",
      "conv1",
      "conversation:updated",
      { conversationId: "conv1" },
    );
  });

  it("reuses an existing active conversation instead of creating one", async () => {
    mocks.convFindFirst.mockResolvedValue({ id: "existing", agentId: "a1" });
    await ingestInboundChannelMessage({
      tenantId: "t1",
      channel: ConversationChannel.WEBCHAT,
      externalId: "sess-9",
      text: "again",
    });
    expect(mocks.convCreate).not.toHaveBeenCalled();
    expect(mocks.convUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "existing" } }),
    );
  });
});
