import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findFirst: vi.fn(),
  findMany: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    chatWidget: {
      findFirst: mocks.findFirst,
      findMany: mocks.findMany,
      create: mocks.create,
      update: mocks.update,
      delete: mocks.remove,
    },
  },
}));

import {
  buildWaLink,
  buildWidgetJs,
  createWidget,
  getPublicWidget,
  sanitizeColor,
  sanitizePhone,
} from "./chatWidget.service";

function dbWidget(overrides: Record<string, unknown> = {}) {
  return {
    id: "w1",
    tenantId: "t1",
    name: "Site",
    phoneNumber: "919876543210",
    prefilledMessage: "Hi!",
    welcomeMessage: null,
    buttonLabel: "Chat with us",
    color: "#25D366",
    position: "right",
    enabled: true,
    createdAt: new Date("2026-06-27T00:00:00.000Z"),
    updatedAt: new Date("2026-06-27T00:00:00.000Z"),
    ...overrides,
  };
}

beforeEach(() => vi.clearAllMocks());

describe("pure helpers", () => {
  it("sanitizePhone keeps only digits", () => {
    expect(sanitizePhone("+91 98765-43210")).toBe("919876543210");
  });
  it("sanitizeColor falls back to WhatsApp green for bad input", () => {
    expect(sanitizeColor("#ABC")).toBe("#ABC");
    expect(sanitizeColor("red")).toBe("#25D366");
    expect(sanitizeColor(null)).toBe("#25D366");
  });
  it("buildWaLink encodes the prefilled message", () => {
    expect(buildWaLink("+91 98765 43210", "hi there")).toBe(
      "https://wa.me/919876543210?text=hi%20there",
    );
    expect(buildWaLink("919876543210")).toBe("https://wa.me/919876543210");
  });
});

describe("buildWidgetJs", () => {
  const js = buildWidgetJs({
    id: "w1",
    name: "Site",
    phoneNumber: "919876543210",
    prefilledMessage: "Hello",
    welcomeMessage: "We reply fast",
    buttonLabel: "Talk to us",
    color: "#0088cc",
    position: "left",
    enabled: true,
    askConsent: false,
    consentText: null,
  });
  it("adds a consent box that switches the link to one carrying the opt-in marker", () => {
    const withConsent = buildWidgetJs({
      id: "w1", name: "Site", phoneNumber: "919876543210", prefilledMessage: "Hello", welcomeMessage: null,
      buttonLabel: "Talk to us", color: "#0088cc", position: "right", enabled: true, askConsent: true, consentText: "Keep me posted",
    });
    expect(withConsent).toContain("Keep me posted");
    expect(withConsent).toContain(`https://wa.me/919876543210?text=${encodeURIComponent("Hello #optin-web")}`);
    expect(withConsent).toContain("t.textContent=c.consent");
    expect(js).toContain('"consent":""');
  });
  it("embeds the wa.me link, color and label", () => {
    expect(js).toContain("https://wa.me/919876543210?text=Hello");
    expect(js).toContain("#0088cc");
    expect(js).toContain("Talk to us");
    expect(js).toContain('"side":"left"');
  });
  it.each([["#25D366", "#000000"], ["#0b5", "#000000"], ["#0b3d2e", "#ffffff"]])("keeps the button text readable on %s", (color, text) => {
    expect(buildWidgetJs({ ...dbWidget(), color } as Parameters<typeof buildWidgetJs>[0])).toContain(`"text":"${text}"`);
  });

  it("applies the label via textContent (no markup injection)", () => {
    expect(js).toContain("s.textContent=c.label");
  });
});

describe("createWidget / getPublicWidget", () => {
  it("normalizes phone, color and position on create", async () => {
    mocks.create.mockImplementation((a: { data: Record<string, unknown> }) => dbWidget(a.data));
    const w = await createWidget("t1", {
      name: "Site",
      phoneNumber: "+91 98765 43210",
      color: "nope",
      position: "weird",
    });
    expect(w.phoneNumber).toBe("919876543210");
    expect(w.color).toBe("#25D366");
    expect(w.position).toBe("right");
  });

  it("getPublicWidget returns null when missing/disabled", async () => {
    mocks.findFirst.mockResolvedValue(null);
    expect(await getPublicWidget("missing")).toBeNull();
    expect(mocks.findFirst).toHaveBeenCalledWith({ where: { id: "missing", enabled: true } });
  });

  it("getPublicWidget returns config when enabled", async () => {
    mocks.findFirst.mockResolvedValue(dbWidget());
    const w = await getPublicWidget("w1");
    expect(w?.phoneNumber).toBe("919876543210");
  });
});
