import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@nexaflow/db";
import { beginBlueTickOrder, checkBlueTickOrder, getBlueTickOrders, handlePaidBlueTickSwiftUpiOrder, submitBlueTickDetails } from "./customerBlueTick.service";
import { createMerchantIntent, type MerchantResult } from "./partnerMerchantClient";

const mockProvider = vi.hoisted(() => ({
  order: null as MerchantResult | null,
  credentials: { credentialId: "fixture-credential", value: { gateway: "SWIFTUPI", mode: "live" } },
}));
vi.mock("./platformSwiftUpiSettings.service", () => ({
  loadPlatformSwiftUpiCredentials: vi.fn(async () => mockProvider.credentials),
}));
vi.mock("./partnerMerchantClient", () => ({
  createMerchantIntent: vi.fn(async (_merchant, input) => {
    mockProvider.order = {
      id: "fixture-bluetick-order", reference: input.id, amountInPaisa: input.amountInPaisa,
      currency: "INR", live: true, paid: false, failed: false, paymentUrl: "https://pay.example.test/blue-tick",
    };
    return mockProvider.order;
  }),
  findSwiftUpiIntent: vi.fn(async (merchant, referenceId) => mockProvider.order?.reference === referenceId ? mockProvider.order : null),
  checkMerchantIntent: vi.fn(async () => mockProvider.order),
}));

describe.skipIf(process.env.NEXAFLOW_COMMERCE_DB_TEST !== "1")("Blue Tick checkout on isolated PostgreSQL", () => {
  const prefix = `blue-tick-verification-${randomUUID()}`;
  let tenantId: string;
  let otherTenantId: string;
  let managedTenantId: string;
  let userId: string;

  beforeAll(async () => {
    const url = new URL(process.env.DATABASE_URL!);
    if (url.hostname !== "127.0.0.1" || url.port !== "55432" || !url.pathname.startsWith("/nexaflow_commerce_")) {
      throw new Error("An isolated local commerce database is required.");
    }
    const tenants = await prisma.$transaction([
      prisma.tenant.create({ data: { name: prefix, type: "DIRECT" } }),
      prisma.tenant.create({ data: { name: `${prefix}-other`, type: "DIRECT" } }),
      prisma.tenant.create({ data: { name: `${prefix}-managed`, type: "BUSINESS" } }),
    ]);
    [tenantId, otherTenantId, managedTenantId] = tenants.map(row => row.id);
    const user = await prisma.user.create({ data: {
      tenantId, name: "Fixture business admin", email: `${prefix}@example.test`,
      password: "not-a-login-hash", role: "BUSINESS_ADMIN",
    } });
    userId = user.id;
  });

  afterAll(async () => {
    await prisma.tenant.deleteMany({ where: { name: { startsWith: prefix } } });
    await prisma.$disconnect();
  });

  it("binds the ₹40,000 inclusive total and admits contact details only after matching capture", async () => {
    const purchase = { tenantId, userId, expectedAmountInPaisa: 4_000_000, idempotencyKey: randomUUID() };
    await expect(getBlueTickOrders(managedTenantId)).rejects.toMatchObject({ statusCode: 403 });
    await expect(beginBlueTickOrder({ ...purchase, expectedAmountInPaisa: 4_720_000 })).rejects.toMatchObject({ statusCode: 409 });
    const opened = await beginBlueTickOrder(purchase);
    expect(opened).toMatchObject({ status: "PENDING", amountInPaisa: 4_000_000, subtotalInPaisa: 3_389_831, taxInPaisa: 610_169 });
    expect(await beginBlueTickOrder(purchase)).toMatchObject({ id: opened.id });
    expect(createMerchantIntent).toHaveBeenCalledTimes(1);
    expect(createMerchantIntent).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      amountInPaisa: 4_000_000, id: opened.id,
    }));
    await expect(beginBlueTickOrder({ ...purchase, idempotencyKey: randomUUID() })).rejects.toMatchObject({ statusCode: 409 });
    const details = { id: opened.id, tenantId, userId, name: "Fixture customer", whatsappNumber: "+919876543210", email: "buyer@example.test" };
    await expect(submitBlueTickDetails(details)).rejects.toMatchObject({ statusCode: 409 });
    await expect(checkBlueTickOrder(otherTenantId, opened.id)).rejects.toMatchObject({ statusCode: 404 });
    await expect(submitBlueTickDetails({ ...details, tenantId: otherTenantId })).rejects.toMatchObject({ statusCode: 404 });
    Object.assign(mockProvider.order!, { paid: true, amountInPaisa: 3_999_999 });
    await expect(handlePaidBlueTickSwiftUpiOrder(opened.id, mockProvider.order!.id, "fixture-credential")).rejects.toMatchObject({ statusCode: 502 });
    expect(await prisma.invoice.count({ where: { tenantId } })).toBe(0);
    Object.assign(mockProvider.order!, { amountInPaisa: 4_000_000 });
    await Promise.all([
      handlePaidBlueTickSwiftUpiOrder(opened.id, mockProvider.order!.id, "fixture-credential"),
      checkBlueTickOrder(tenantId, opened.id),
    ]);
    const invoices = await prisma.invoice.findMany({ where: { tenantId } });
    expect(invoices).toHaveLength(1);
    expect(invoices[0]).toMatchObject({ blueTickOrderId: opened.id, amountInPaisa: 4_000_000, subscriptionId: null });
    const requests = await Promise.all([submitBlueTickDetails(details), submitBlueTickDetails(details)]);
    expect(requests[0]).toMatchObject({ status: "PAID", supportTicketId: expect.any(String) });
    expect(requests[1].supportTicketId).toBe(requests[0].supportTicketId);
    const tickets = await prisma.supportTicket.findMany({ where: { tenantId }, include: { messages: true } });
    expect(tickets).toHaveLength(1);
    expect(tickets[0].messages[0].content).toContain(details.whatsappNumber);
    expect(await prisma.walletTransaction.count({ where: { tenantId } })).toBe(0);
    expect(await prisma.subscription.count({ where: { tenantId } })).toBe(0);
  });
});
