import { beforeEach, expect, it, vi } from "vitest";
import type { Prisma } from "@nexaflow/db";
const m = vi.hoisted(() => ({ fingerprint: vi.fn(), binding: vi.fn(), create: vi.fn() }));
vi.mock("./aiAgentChannelBinding.service", () => ({ isNativeAiChannel: (c: string) => ["INSTAGRAM", "FACEBOOK", "WEBCHAT"].includes(c), getNativeAccountFingerprint: m.fingerprint }));
import { createNativeAiReplyOutbox, signedSocialInboundAt } from "./nativeAiReplyOutbox.service";
const db = { aiAgentChannelBinding: { findUnique: m.binding }, nativeAiReplyJob: { create: m.create } } as unknown as Prisma.TransactionClient;
beforeEach(() => { vi.resetAllMocks(); m.fingerprint.mockResolvedValue("connection-fingerprint"); });
it("does not queue a missing, expired or untrusted social timestamp", async () => {
  const now = new Date();
  for (const inboundAt of [undefined, new Date(now.getTime() - 86_400_000), new Date(now.getTime() + 60_001)]) {
    await createNativeAiReplyOutbox(db, { tenantId: "tenant", channel: "INSTAGRAM", accountId: "IG1", messageId: "inbound", inboundAt, eligible: true }, now);
  }
  expect(m.binding).not.toHaveBeenCalled(); expect(m.create).not.toHaveBeenCalled();
  expect(signedSocialInboundAt("123")).toBeUndefined(); expect(signedSocialInboundAt(NaN)).toBeUndefined();
});
it("requires an explicitly enabled active binding before recording a durable claim", async () => {
  const input = { tenantId: "tenant", channel: "WEBCHAT", accountId: "tenant", messageId: "inbound", inboundAt: new Date(), eligible: true };
  m.binding.mockResolvedValue(null); await createNativeAiReplyOutbox(db, input);
  m.binding.mockResolvedValue({ enabled: false, agent: { status: "ACTIVE" } }); await createNativeAiReplyOutbox(db, input);
  m.binding.mockResolvedValue({ enabled: true, agent: { status: "DRAFT" } }); await createNativeAiReplyOutbox(db, input);
  expect(m.create).not.toHaveBeenCalled();
  m.binding.mockResolvedValue({ id: "binding", agentId: "agent", enabled: true, updatedAt: new Date(), agent: { status: "ACTIVE" } });
  await createNativeAiReplyOutbox(db, input);
  expect(m.create).toHaveBeenCalledWith({ data: expect.objectContaining({ tenantId: "tenant", inboundMessageId: "inbound", accountFingerprint: "connection-fingerprint", bindingId: "binding" }) });
});
