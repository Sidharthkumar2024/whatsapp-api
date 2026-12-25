import { beforeEach, describe, expect, it, vi } from "vitest";
import { CallDirection, CallStatus } from "@nexaflow/db";

const mocks = vi.hoisted(() => ({
  tenantFindUnique: vi.fn(),
  callLogCount: vi.fn(),
  contactUpsert: vi.fn(),
  convFindFirst: vi.fn(),
  convCreate: vi.fn(),
  convUpdate: vi.fn(),
  msgCreate: vi.fn(),
  sendWhatsAppText: vi.fn(),
  assertCanSend: vi.fn(),
  recordSend: vi.fn(),
  assertCanAffordMessage: vi.fn(),
  debitMessage: vi.fn(),
  getTenantWabaConfig: vi.fn(),
}));

vi.mock("@nexaflow/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@nexaflow/db")>();
  return {
    ...actual,
    prisma: {
      tenant: { findUnique: mocks.tenantFindUnique },
      callLog: { count: mocks.callLogCount },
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
vi.mock("./whatsapp.service", () => ({ sendWhatsAppText: mocks.sendWhatsAppText }));
vi.mock("./sendThrottle.service", () => ({
  assertCanSend: mocks.assertCanSend,
  recordSend: mocks.recordSend,
}));
vi.mock("./billing.service", () => ({
  assertCanAffordMessage: mocks.assertCanAffordMessage,
  debitMessage: mocks.debitMessage,
}));
vi.mock("./conversationSend.service", () => ({
  getTenantWabaConfig: mocks.getTenantWabaConfig,
}));

import {
  isMissedInboundCall,
  normalizeMissedCallConfig,
  maybeSendMissedCallTextBack,
} from "./missedCallTextBack.service";

beforeEach(() => {
  Object.values(mocks).forEach((m) => (m as ReturnType<typeof vi.fn>).mockReset());
  mocks.getTenantWabaConfig.mockResolvedValue({
    phoneNumberId: "PN1",
    accessToken: "tok",
  });
  mocks.callLogCount.mockResolvedValue(0);
  mocks.contactUpsert.mockResolvedValue({ id: "c1", optedOut: false });
  mocks.convFindFirst.mockResolvedValue({ id: "conv0", lastInboundAt: new Date() });
  mocks.convCreate.mockResolvedValue({ id: "conv1" });
  mocks.sendWhatsAppText.mockResolvedValue("wamid.textback");
});

describe("normalizeMissedCallConfig", () => {
  it("defaults to disabled with a canned message and 60m cooldown", () => {
    const c = normalizeMissedCallConfig(null);
    expect(c.enabled).toBe(false);
    expect(c.message.length).toBeGreaterThan(0);
    expect(c.cooldownMinutes).toBe(60);
  });

  it("clamps cooldown to [0, 1440] and trims a custom message", () => {
    const c = normalizeMissedCallConfig({
      enabled: true,
      message: "  Call us back!  ",
      cooldownMinutes: 99999,
    });
    expect(c.enabled).toBe(true);
    expect(c.message).toBe("Call us back!");
    expect(c.cooldownMinutes).toBe(1440);
  });
});

describe("isMissedInboundCall", () => {
  it("is true for inbound MISSED / NO_ANSWER / BUSY", () => {
    expect(isMissedInboundCall(CallDirection.INBOUND, CallStatus.MISSED)).toBe(true);
    expect(isMissedInboundCall(CallDirection.INBOUND, CallStatus.NO_ANSWER)).toBe(true);
    expect(isMissedInboundCall(CallDirection.INBOUND, CallStatus.BUSY)).toBe(true);
  });
  it("is false for completed or outbound calls", () => {
    expect(isMissedInboundCall(CallDirection.INBOUND, CallStatus.COMPLETED)).toBe(false);
    expect(isMissedInboundCall(CallDirection.OUTBOUND, CallStatus.MISSED)).toBe(false);
  });
});

describe("maybeSendMissedCallTextBack", () => {
  const base = {
    tenantId: "t1",
    callLogId: "call1",
    direction: CallDirection.INBOUND,
    status: CallStatus.MISSED,
    fromNumber: "+919812345678",
  };

  it("skips a completed call without touching config", async () => {
    const r = await maybeSendMissedCallTextBack({ ...base, status: CallStatus.COMPLETED });
    expect(r.sent).toBe(false);
    expect(mocks.tenantFindUnique).not.toHaveBeenCalled();
  });

  it("skips when the feature is disabled", async () => {
    mocks.tenantFindUnique.mockResolvedValue({ missedCallConfig: { enabled: false } });
    const r = await maybeSendMissedCallTextBack(base);
    expect(r.sent).toBe(false);
    expect(r.reason).toMatch(/disabled/);
    expect(mocks.sendWhatsAppText).not.toHaveBeenCalled();
  });

  it("skips within cooldown of a prior missed call", async () => {
    mocks.tenantFindUnique.mockResolvedValue({
      missedCallConfig: { enabled: true, cooldownMinutes: 60 },
    });
    mocks.callLogCount.mockResolvedValue(1);
    const r = await maybeSendMissedCallTextBack(base);
    expect(r.sent).toBe(false);
    expect(r.reason).toMatch(/cooldown/);
    expect(mocks.sendWhatsAppText).not.toHaveBeenCalled();
  });

  it("skips an opted-out caller", async () => {
    mocks.tenantFindUnique.mockResolvedValue({ missedCallConfig: { enabled: true } });
    mocks.contactUpsert.mockResolvedValue({ id: "c1", optedOut: true });
    const r = await maybeSendMissedCallTextBack(base);
    expect(r.sent).toBe(false);
    expect(r.reason).toMatch(/opted out/);
  });

  it.each([null, { lastInboundAt: new Date(Date.now() - 25 * 3_600_000) }])(
    "skips a caller with no WhatsApp message in the last 24 hours", async (chat) => {
      mocks.tenantFindUnique.mockResolvedValue({ missedCallConfig: { enabled: true } });
      mocks.convFindFirst.mockResolvedValue(chat);
      const r = await maybeSendMissedCallTextBack(base);
      expect(r).toMatchObject({ sent: false, reason: expect.stringMatching(/24 hours/) });
      expect(mocks.sendWhatsAppText).not.toHaveBeenCalled();
      expect(mocks.debitMessage).not.toHaveBeenCalled();
    });

  it("sends the text-back and persists an outbound message when eligible", async () => {
    mocks.tenantFindUnique.mockResolvedValue({
      missedCallConfig: { enabled: true, message: "We missed you!", cooldownMinutes: 60 },
    });
    const r = await maybeSendMissedCallTextBack(base);
    expect(r.sent).toBe(true);
    expect(r.messageId).toBe("wamid.textback");
    // Sent to the caller without the leading +.
    expect(mocks.sendWhatsAppText).toHaveBeenCalledWith(
      expect.objectContaining({ to: "919812345678", body: "We missed you!" }),
    );
    expect(mocks.recordSend).toHaveBeenCalled();
    expect(mocks.debitMessage).toHaveBeenCalled();
    expect(mocks.msgCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ direction: "OUTBOUND", content: "We missed you!" }),
      }),
    );
  });
});
