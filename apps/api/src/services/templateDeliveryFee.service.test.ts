import { TemplateStatus } from "@nexaflow/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { stampVerifiedMetaBusinessId } from "../lib/metaDirectBilling";
import { encryptToken } from "../lib/tokenCrypto";
import {
  confirmTemplateDeliveryFee,
  prepareTemplateDeliveryFee,
  TEMPLATE_DELIVERY_FEE_IN_PAISA,
  templateDeliveryFeeEnabled,
  type TemplateDeliveryFeeSource,
} from "./templateDeliveryFee.service";

const mocks = vi.hoisted(() => ({
  transaction: vi.fn(),
  findTenant: vi.fn(),
  findTemplate: vi.fn(),
  create: vi.fn(),
  updateMany: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: { $transaction: mocks.transaction, templateDeliveryFee: { updateMany: mocks.updateMany } },
}));

const sender = {
  tenantId: "tenant-a",
  phoneNumberId: "202",
  accessToken: "fixture-token",
  templateId: "utility",
  source: "MANUAL",
} as const;
const wabaId = "101";
const deliveredAt = new Date("2026-11-10T04:00:00Z");
const readAt = new Date("2026-11-10T04:01:00Z");
const callback = {
  wabaId,
  phoneNumberId: sender.phoneNumberId,
  metaMessageId: "wamid.template-delivery",
  status: "delivered",
  eventAt: deliveredAt,
};

type Fee = {
  id: string;
  tenantId: string;
  wabaId: string;
  phoneNumberId: string;
  templateCategory: string;
  source: TemplateDeliveryFeeSource;
  amountInPaisa: number;
  metaMessageId: string | null;
  deliveredAt: Date | null;
  settledAt: Date | null;
};

const utility = {
  id: sender.templateId,
  tenantId: sender.tenantId,
  status: TemplateStatus.APPROVED,
  metaTemplateId: "304",
  category: "UTILITY",
};
const templates = [
  utility,
  { ...utility, id: "marketing", category: "MARKETING" },
  { ...utility, id: "authentication", category: "AUTHENTICATION" },
  { ...utility, id: "draft", status: TemplateStatus.DRAFT },
  { ...utility, id: "foreign", tenantId: "tenant-b" },
  { ...utility, id: "unlinked", metaTemplateId: null },
  { ...utility, id: "blank-meta-id", metaTemplateId: " " },
  { ...utility, id: "other-category", category: "SERVICE" },
];
const fees = new Map<string, Fee>();

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("WHATSAPP_TEMPLATE_PLATFORM_FEE_ENABLED", "true");
  vi.stubEnv("TENANT_TOKEN_ENCRYPTION_KEY", "fixture-template-fee-key");
  fees.clear();

  mocks.transaction.mockImplementation(async (operation) => operation({
    tenant: { findUnique: mocks.findTenant },
    whatsAppTemplate: { findFirst: mocks.findTemplate },
    templateDeliveryFee: { create: mocks.create },
  }));
  mocks.findTenant.mockResolvedValue({
    wabaId,
    wabaPhoneNumber: sender.phoneNumberId,
    wabaAccessToken: encryptToken(sender.accessToken),
    metaBusinessId: stampVerifiedMetaBusinessId("303"),
  });
  mocks.findTemplate.mockImplementation(async ({ where }) => templates.find((template) =>
    template.id === where.id &&
    template.tenantId === where.tenantId &&
    template.status === where.status &&
    template.metaTemplateId !== where.metaTemplateId.not &&
    where.category.in.includes(template.category),
  ) ?? null);
  mocks.create.mockImplementation(async ({ data }) => {
    const id = `c${String(fees.size + 1).padStart(24, "0")}`;
    fees.set(id, { ...data, id, metaMessageId: null, deliveredAt: null, settledAt: null });
    return { id };
  });
  mocks.updateMany.mockImplementation(async ({ where, data }) => {
    const row = fees.get(where.id);
    if (!row || row.wabaId !== where.wabaId || row.phoneNumberId !== where.phoneNumberId ||
        row.metaMessageId !== where.metaMessageId || row.deliveredAt !== where.deliveredAt ||
        row.settledAt !== where.settledAt) return { count: 0 };
    if ([...fees.values()].some((fee) => fee.metaMessageId === data.metaMessageId)) {
      throw Object.assign(new Error("Unique Meta ID"), { code: "P2002" });
    }
    Object.assign(row, data);
    return { count: 1 };
  });
});

afterEach(() => vi.unstubAllEnvs());

describe("prepareTemplateDeliveryFee", () => {
  it.each([undefined, "false", "TRUE"])("keeps fee preparation off for flag %s", async (flag) => {
    vi.stubEnv("WHATSAPP_TEMPLATE_PLATFORM_FEE_ENABLED", flag);
    expect(templateDeliveryFeeEnabled()).toBe(false);
    await expect(prepareTemplateDeliveryFee(sender)).resolves.toBeUndefined();
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it.each([undefined, "CHATBOT", "DRIP", "manual"])("does not prepare for source %s", async (source) => {
    await expect(prepareTemplateDeliveryFee({
      ...sender,
      source: source as TemplateDeliveryFeeSource | undefined,
    })).resolves.toBeUndefined();
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it.each([
    { source: "MANUAL", templateId: "utility", category: "UTILITY" },
    { source: "PUBLIC_API", templateId: "authentication", category: "AUTHENTICATION" },
    { source: "CAMPAIGN", templateId: "marketing", category: "MARKETING" },
  ] as const)("prepares exactly 8 paise for $source with an approved $category template", async ({ source, templateId, category }) => {
    const token = await prepareTemplateDeliveryFee({ ...sender, source, templateId });
    expect(templateDeliveryFeeEnabled()).toBe(true);
    expect(TEMPLATE_DELIVERY_FEE_IN_PAISA).toBe(8);
    expect(token).toMatch(/^nexa-template-fee:v1:c[a-z0-9]{24}$/);
    expect([...fees.values()]).toEqual([{
      id: token!.split(":").at(-1),
      tenantId: sender.tenantId,
      wabaId,
      phoneNumberId: sender.phoneNumberId,
      source,
      templateCategory: category,
      amountInPaisa: 8,
      metaMessageId: null,
      deliveredAt: null,
      settledAt: null,
    }]);
    expect(mocks.findTenant).toHaveBeenCalledWith(expect.objectContaining({ where: { id: sender.tenantId } }));
    expect(mocks.findTemplate).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: templateId, tenantId: sender.tenantId, status: TemplateStatus.APPROVED }),
    }));
  });

  it.each([
    { metaBusinessId: "303" },
    { metaBusinessId: null },
    { wabaId: null },
    { wabaPhoneNumber: "other-phone" },
    { wabaAccessToken: "other-token" },
  ])("rejects an unverified or mismatched sender %#", async (overrides) => {
    mocks.findTenant.mockResolvedValue({
      wabaId,
      wabaPhoneNumber: sender.phoneNumberId,
      wabaAccessToken: sender.accessToken,
      metaBusinessId: stampVerifiedMetaBusinessId("303"),
      ...overrides,
    });
    await expect(prepareTemplateDeliveryFee(sender)).resolves.toBeUndefined();
    expect(mocks.findTemplate).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it.each([undefined, "draft", "foreign", "unlinked", "blank-meta-id", "other-category"])(
    "does not prepare against missing or ineligible template %s",
    async (templateId) => {
      await expect(prepareTemplateDeliveryFee({ ...sender, templateId })).resolves.toBeUndefined();
      expect(mocks.create).not.toHaveBeenCalled();
    },
  );

  it("propagates a preparation write failure", async () => {
    mocks.create.mockRejectedValueOnce(new Error("Database unavailable"));
    await expect(prepareTemplateDeliveryFee(sender)).rejects.toThrow("Database unavailable");
  });
});

describe("confirmTemplateDeliveryFee", () => {
  it.each(["sent", "failed", "queued"])("does not assess a %s callback", async (status) => {
    const callbackData = await prepareTemplateDeliveryFee(sender);
    await confirmTemplateDeliveryFee({ ...callback, callbackData, status });
    expect(mocks.updateMany).not.toHaveBeenCalled();
    expect([...fees.values()][0].deliveredAt).toBeNull();
  });

  it("ignores missing or malformed markers, IDs, and dates", async () => {
    const callbackData = await prepareTemplateDeliveryFee(sender);
    await confirmTemplateDeliveryFee({ ...callback, callbackData: undefined });
    await confirmTemplateDeliveryFee({ ...callback, callbackData: "nexa-template-fee:v1:bad" });
    await confirmTemplateDeliveryFee({ ...callback, callbackData, metaMessageId: " " });
    await confirmTemplateDeliveryFee({ ...callback, callbackData, eventAt: new Date(NaN) });
    expect(mocks.updateMany).not.toHaveBeenCalled();
  });

  it("binds the callback to the exact stored WABA and phone", async () => {
    const callbackData = await prepareTemplateDeliveryFee(sender);
    await confirmTemplateDeliveryFee({ ...callback, callbackData, wabaId: "other-waba" });
    await confirmTemplateDeliveryFee({ ...callback, callbackData, phoneNumberId: "other-phone" });
    expect([...fees.values()][0]).toMatchObject({ deliveredAt: null, metaMessageId: null });
  });

  it("records delivery once, accepts read as delivery evidence, and keeps already prepared rows confirmable after opt-out", async () => {
    const callbackData = await prepareTemplateDeliveryFee(sender);
    vi.stubEnv("WHATSAPP_TEMPLATE_PLATFORM_FEE_ENABLED", "false");
    await confirmTemplateDeliveryFee({ ...callback, callbackData, status: "read", eventAt: readAt });
    await Promise.all([
      confirmTemplateDeliveryFee({ ...callback, callbackData }),
      confirmTemplateDeliveryFee({ ...callback, callbackData, metaMessageId: "wamid.mismatch" }),
    ]);
    expect([...fees.values()][0]).toMatchObject({
      amountInPaisa: 8,
      metaMessageId: callback.metaMessageId,
      deliveredAt: readAt,
      settledAt: null,
    });
  });

  it("does not assess the same Meta ID against a second pending row", async () => {
    const first = await prepareTemplateDeliveryFee(sender);
    const second = await prepareTemplateDeliveryFee(sender);
    await Promise.all([
      confirmTemplateDeliveryFee({ ...callback, callbackData: first }),
      confirmTemplateDeliveryFee({ ...callback, callbackData: second }),
    ]);
    expect([...fees.values()].filter((fee) => fee.deliveredAt !== null)).toHaveLength(1);
    expect([...fees.values()].filter((fee) => fee.metaMessageId === callback.metaMessageId)).toHaveLength(1);
  });

  it("propagates other confirmation failures for retry", async () => {
    const callbackData = await prepareTemplateDeliveryFee(sender);
    mocks.updateMany.mockRejectedValueOnce(new Error("Database unavailable"));
    await expect(confirmTemplateDeliveryFee({ ...callback, callbackData })).rejects.toThrow("Database unavailable");
  });
});
