import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findFirst: vi.fn(),
  findMany: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  toString: vi.fn(),
}));

vi.mock("qrcode", () => ({ default: { toString: mocks.toString } }));
vi.mock("@nexaflow/db", () => ({
  prisma: {
    qrCode: {
      findFirst: mocks.findFirst,
      findMany: mocks.findMany,
      create: mocks.create,
      update: mocks.update,
      delete: mocks.remove,
    },
  },
}));

import { buildWaMeUrl, createQrCode, deleteQrCode, listQrCodes } from "./qrCode.service";

function dbRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "q1",
    tenantId: "t1",
    name: "Menu QR",
    phoneNumber: "+1 (555) 123-4567",
    prefilledMessage: "see the menu",
    scanCount: 0,
    createdAt: new Date("2026-06-25T00:00:00.000Z"),
    updatedAt: new Date("2026-06-25T00:00:00.000Z"),
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.toString.mockResolvedValue("<svg>mock</svg>");
});

describe("buildWaMeUrl", () => {
  it("strips non-digits from the phone and encodes the message", () => {
    expect(buildWaMeUrl("+1 (555) 123-4567", "see the menu")).toBe(
      "https://wa.me/15551234567?text=see%20the%20menu",
    );
  });
  it("omits ?text when there is no message", () => {
    expect(buildWaMeUrl("+15551234567")).toBe("https://wa.me/15551234567");
    expect(buildWaMeUrl("+15551234567", "   ")).toBe("https://wa.me/15551234567");
  });
});

describe("createQrCode / listQrCodes / deleteQrCode", () => {
  it("creates and returns the wa.me URL + rendered svg", async () => {
    mocks.create.mockImplementation((args: { data: Record<string, unknown> }) => dbRow(args.data));
    const q = await createQrCode("t1", { name: "Menu QR", phoneNumber: "+15551234567", prefilledMessage: "hi" });
    expect(q.waUrl).toBe("https://wa.me/15551234567?text=hi");
    expect(q.svg).toBe("<svg>mock</svg>");
    expect(mocks.toString).toHaveBeenCalledWith(
      "https://wa.me/15551234567?text=hi",
      expect.objectContaining({ type: "svg" }),
    );
  });

  it("lists tenant QR codes", async () => {
    mocks.findMany.mockResolvedValue([dbRow()]);
    const list = await listQrCodes("t1");
    expect(list).toHaveLength(1);
    expect(list[0].waUrl).toContain("https://wa.me/15551234567");
  });

  it("404s on delete when not found", async () => {
    mocks.findFirst.mockResolvedValue(null);
    await expect(deleteQrCode("t1", "x")).rejects.toThrow(/not found/i);
  });
});
