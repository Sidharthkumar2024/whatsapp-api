import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  segmentFindFirst: vi.fn(),
  contactFindMany: vi.fn(),
  contactFindFirst: vi.fn(),
  tenantFindFirst: vi.fn(),
  sendEmail: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    segment: { findFirst: mocks.segmentFindFirst },
    contact: { findMany: mocks.contactFindMany, findFirst: mocks.contactFindFirst },
    tenant: { findFirst: mocks.tenantFindFirst },
  },
}));
vi.mock("./email.service", () => ({ sendEmail: mocks.sendEmail }));
vi.mock("./emailUnsubscribe.service", () => ({ emailUnsubscribeUrl: () => "https://api.example.test/public/email-unsubscribe?token=fixture" }));

import { emailBroadcastToSegment, toHtml } from "./emailMarketing.service";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.sendEmail.mockResolvedValue(undefined);
  mocks.tenantFindFirst.mockResolvedValue({ id: "t1" });
  mocks.contactFindFirst.mockImplementation(({ where }: { where: { id: string; email: string; emailOptedOut: boolean } }) => where.emailOptedOut ? null : ({ ...where, name: "Asha" }));
});

describe("toHtml", () => {
  it("escapes markup and converts newlines", () => {
    expect(toHtml("a<b> & c\nd")).toBe("<p>a&lt;b&gt; &amp; c<br>d</p>");
  });
});

describe("emailBroadcastToSegment", () => {
  it("requires subject + body", async () => {
    await expect(emailBroadcastToSegment("t1", "s1", "", "body")).rejects.toThrow(/required/i);
  });

  it("404s for a missing segment", async () => {
    mocks.segmentFindFirst.mockResolvedValue(null);
    await expect(emailBroadcastToSegment("t1", "nope", "Hi", "body")).rejects.toThrow(/not found/i);
  });

  it("tallies sent vs failed across recipients", async () => {
    mocks.segmentFindFirst.mockResolvedValue({ id: "s1", sources: ["META_ADS"] });
    mocks.contactFindMany.mockResolvedValue([
      { id: "c1", email: "a@x.com" },
      { id: "c2", email: "b@x.com" },
    ]);
    mocks.sendEmail.mockImplementation(async (p: { to: string }) => {
      if (p.to === "b@x.com") throw new Error("smtp down");
    });
    const result = await emailBroadcastToSegment("t1", "s1", "Sale", "Big sale!");
    expect(result).toEqual({ total: 2, sent: 1, failed: 1, skipped: 0 });
    expect(mocks.sendEmail).toHaveBeenCalledTimes(2);
    expect(mocks.sendEmail).toHaveBeenCalledWith(expect.objectContaining({
      to: "a@x.com", tenantId: "t1", requireDelivery: true,
    }));
  });
});
