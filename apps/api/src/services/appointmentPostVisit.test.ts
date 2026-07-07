// Review-to-revenue loop: the post-visit message includes the Google
// review link only when the AI Receptionist review-request is fully on.

import { describe, it, expect, vi } from "vitest";

// appointment.service pulls in BullMQ + WhatsApp/billing at import; stub
// them so importing the pure body builder is cheap and side-effect-free.
vi.mock("../lib/queue", () => ({
  getAppointmentQueue: vi.fn(),
  getQueueConnection: vi.fn(),
  QueueNames: { APPOINTMENT_DISPATCH: "appointment-dispatch" },
  trackWorker: vi.fn(),
}));
vi.mock("../lib/tokenCrypto", () => ({ decryptTokenIfNeeded: vi.fn() }));
vi.mock("./whatsapp.service", () => ({ sendWhatsAppText: vi.fn() }));
vi.mock("./sendThrottle.service", () => ({
  canSendNow: vi.fn(),
  recordSend: vi.fn(),
}));
vi.mock("./billing.service", () => ({
  assertCanAffordMessage: vi.fn(),
  debitMessage: vi.fn(),
}));
vi.mock("@nexaflow/db", () => ({ prisma: {} }));

import { buildPostVisitBody } from "./appointment.service";

const base = {
  contactName: "Asha",
  tenantName: "Glow Salon",
  serviceName: "Hair Spa",
};

describe("buildPostVisitBody", () => {
  it("appends the review link when receptionist review-request is fully on", () => {
    const body = buildPostVisitBody({
      ...base,
      receptionistConfig: {
        enabled: true,
        reviewRequest: true,
        reviewLink: "https://g.page/r/abc/review",
      },
    });
    expect(body).toContain("Glow Salon");
    expect(body).toContain("Google review");
    expect(body).toContain("https://g.page/r/abc/review");
    expect(body).not.toContain("1-5");
  });

  it("falls back to the neutral rating ask when review-request is off", () => {
    const body = buildPostVisitBody({
      ...base,
      receptionistConfig: { enabled: true, reviewRequest: false, reviewLink: null },
    });
    expect(body).toContain("1-5");
    expect(body).not.toContain("http");
  });

  it("does not dump a link when the receptionist is disabled", () => {
    const body = buildPostVisitBody({
      ...base,
      receptionistConfig: {
        enabled: false,
        reviewRequest: true,
        reviewLink: "https://g.page/r/abc/review",
      },
    });
    expect(body).not.toContain("http");
    expect(body).toContain("1-5");
  });

  it("falls back when there is no config at all", () => {
    const body = buildPostVisitBody({ ...base, receptionistConfig: null });
    expect(body).toContain("1-5");
  });
});
