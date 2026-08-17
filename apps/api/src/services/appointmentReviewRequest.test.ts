import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  appointmentFindUnique: vi.fn(),
  appointmentUpdateMany: vi.fn(),
  appointmentUpdate: vi.fn(),
  campaignCreate: vi.fn(),
  transaction: vi.fn(),
  listTemplates: vi.fn(),
  enqueue: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    appointment: { findUnique: mocks.appointmentFindUnique },
    $transaction: mocks.transaction,
  },
  CampaignStatus: { DRAFT: "DRAFT", SCHEDULED: "SCHEDULED" },
  CampaignType: { REVIEW_REQUEST: "REVIEW_REQUEST" },
}));
vi.mock("../lib/queue", () => ({
  getAppointmentQueue: vi.fn(), getQueueConnection: vi.fn(), trackWorker: vi.fn(),
  QueueNames: { APPOINTMENT_DISPATCH: "appointment-dispatch" },
}));
vi.mock("../lib/tokenCrypto", () => ({ decryptTokenIfNeeded: vi.fn() }));
vi.mock("./whatsapp.service", () => ({ sendWhatsAppText: vi.fn() }));
vi.mock("./sendThrottle.service", () => ({ canSendNow: vi.fn(), recordSend: vi.fn() }));
vi.mock("./billing.service", () => ({ assertCanAffordMessage: vi.fn(), debitMessage: vi.fn() }));
vi.mock("./campaign.service", () => ({ enqueueCampaign: mocks.enqueue }));
vi.mock("./reviewRequest.service", () => ({
  REVIEW_REQUEST_DESCRIPTION_PREFIX: "[review-request]",
  buildReviewTemplateParams: (_count: number, name: string, url: string) => [name, url],
  getReviewTemplateVariableCount: () => 2,
  listAvailableReviewTemplates: mocks.listTemplates,
}));

const dueAppointment = {
  id: "appt1",
  tenantId: "tenant1",
  status: "COMPLETED",
  completedAt: new Date("2026-08-12T12:00:00.000Z"),
  postVisitSentAt: null,
  reviewRequestOptInAt: new Date("2026-08-12T10:00:00.000Z"),
  reviewRequestOptInSource: "PUBLIC_BOOKING",
  reviewRequestCampaignId: null,
  contact: {
    id: "contact1",
    optedOut: false,
    whatsappReachable: true,
    channel: "WHATSAPP",
  },
  tenant: {
    id: "tenant1",
    name: "Nexa Dental",
    receptionistConfig: {
      enabled: true,
      reviewRequest: true,
      reviewDelayHours: 0,
      reviewLink: "https://g.page/r/test/review",
    },
  },
};

describe("queueAppointmentReviewRequest", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.transaction.mockImplementation(async (callback) => callback({
      appointment: {
        updateMany: mocks.appointmentUpdateMany,
        update: mocks.appointmentUpdate,
      },
      campaign: { create: mocks.campaignCreate },
    }));
  });

  it("does nothing without purpose-specific review consent", async () => {
    mocks.appointmentFindUnique.mockResolvedValue({
      ...dueAppointment,
      reviewRequestOptInAt: null,
    });
    const { queueAppointmentReviewRequest } = await import("./appointment.service");

    await expect(queueAppointmentReviewRequest("appt1")).resolves.toBeNull();
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("atomically queues one approved template campaign and links it to the visit", async () => {
    mocks.appointmentFindUnique.mockResolvedValue(dueAppointment);
    mocks.listTemplates.mockResolvedValue([{ id: "tpl1", bodyText: "Hi {{1}} {{2}}" }]);
    mocks.appointmentUpdateMany.mockResolvedValue({ count: 1 });
    mocks.campaignCreate.mockResolvedValue({ id: "campaign1" });
    const { queueAppointmentReviewRequest } = await import("./appointment.service");

    await expect(queueAppointmentReviewRequest("appt1")).resolves.toBe("campaign1");
    expect(mocks.campaignCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        tenantId: "tenant1",
        type: "REVIEW_REQUEST",
        status: "SCHEDULED",
        templateId: "tpl1",
        totalContacts: 1,
      }),
    });
    expect(mocks.appointmentUpdate).toHaveBeenCalledWith({
      where: { id: "appt1" },
      data: { reviewRequestCampaignId: "campaign1" },
    });
    expect(mocks.enqueue).toHaveBeenCalledWith("campaign1");
  });

  it("loses the compare-and-swap race without creating a duplicate", async () => {
    mocks.appointmentFindUnique.mockResolvedValue(dueAppointment);
    mocks.listTemplates.mockResolvedValue([{ id: "tpl1", bodyText: "Hi {{1}} {{2}}" }]);
    mocks.appointmentUpdateMany.mockResolvedValue({ count: 0 });
    const { queueAppointmentReviewRequest } = await import("./appointment.service");

    await expect(queueAppointmentReviewRequest("appt1")).resolves.toBeNull();
    expect(mocks.campaignCreate).not.toHaveBeenCalled();
    expect(mocks.enqueue).not.toHaveBeenCalled();
  });
});
