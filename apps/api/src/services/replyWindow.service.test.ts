import { beforeEach, describe, expect, it, vi } from "vitest";

const findFirst = vi.hoisted(() => vi.fn());
vi.mock("@nexaflow/db", () => ({ prisma: { conversation: { findFirst } } }));

import { assertOpenReplyWindow, hasOpenReplyWindow } from "./replyWindow.service";

const hoursAgo = (hours: number) => ({ lastInboundAt: new Date(Date.now() - hours * 3_600_000) });

describe("reply window (ADR-141)", () => {
  beforeEach(() => findFirst.mockReset());

  it("is open only within 24 hours of the customer's own message", async () => {
    findFirst.mockResolvedValueOnce(hoursAgo(23));
    expect(await hasOpenReplyWindow("t1", "c1")).toBe(true);
    findFirst.mockResolvedValueOnce(hoursAgo(25));
    expect(await hasOpenReplyWindow("t1", "c1")).toBe(false);
    findFirst.mockResolvedValueOnce(null);
    expect(await hasOpenReplyWindow("t1", "c1")).toBe(false);
  });

  it("looks only at this workspace's WhatsApp chats on the primary number", async () => {
    findFirst.mockResolvedValue(hoursAgo(1));
    await hasOpenReplyWindow("t1", "c1");
    expect(findFirst.mock.calls[0][0].where).toEqual({
      tenantId: "t1", contactId: "c1", channel: "WHATSAPP", lastInboundAt: { not: null },
      OR: [{ wabaNumberId: null }, { wabaNumber: { tenantId: "t1", isPrimary: true } }],
    });
  });

  it("refuses free text when closed", async () => {
    findFirst.mockResolvedValue(null);
    await expect(assertOpenReplyWindow("t1", "c1")).rejects.toMatchObject({ statusCode: 400 });
  });
});
