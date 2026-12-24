import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ orders: vi.fn(), getOrder: vi.fn(), sync: vi.fn() }));
vi.mock("@nexaflow/db", () => ({ prisma: { order: { findMany: mocks.orders } } }));
vi.mock("../lib/redis", () => ({ getRedis: vi.fn() }));
vi.mock("./order.service", () => ({ getOrder: mocks.getOrder }));
vi.mock("./chatPaymentGateways.service", () => ({ LINK_PREFIX: { RAZORPAY: "plink_", CASHFREE: "cf_", PHONEPE: "pp_", PAYU: "pu_", STRIPE: "cs_" } }));
vi.mock("./paymentInChat.service", () => ({ syncPaymentLink: mocks.sync }));

import { syncOpenPaymentLinks } from "./chatPaymentSync.service";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getOrder.mockImplementation(async (tenantId: string, id: string) => ({ tenantId, id }));
});

describe("syncOpenPaymentLinks", () => {
  it("checks each open link in its own workspace, and one failure doesn't stop the rest", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    mocks.orders.mockResolvedValue([{ id: "o1", tenantId: "t1", contactId: "c1" }, { id: "o2", tenantId: "t2", contactId: "c2" }]);
    mocks.sync.mockRejectedValueOnce(new Error("gateway down"));
    await expect(syncOpenPaymentLinks(new Date("2026-12-24T10:07:00Z"))).resolves.toBe(2);
    expect(mocks.getOrder).toHaveBeenCalledWith("t2", "o2");
    expect(mocks.sync).toHaveBeenLastCalledWith({ tenantId: "t2", order: { tenantId: "t2", id: "o2" }, contactId: "c2", source: "gateway_check" });
  });

  it("looks at older links only every 15 minutes, and never at Razorpay's", async () => {
    mocks.orders.mockResolvedValue([]);
    await syncOpenPaymentLinks(new Date("2026-12-24T10:07:00Z"));
    await syncOpenPaymentLinks(new Date("2026-12-24T10:15:00Z"));
    const [fresh, older] = mocks.orders.mock.calls.map(([query]) => query.where);
    expect(fresh.createdAt.gte).toEqual(new Date("2026-12-24T08:07:00Z"));
    expect(older.createdAt.gte).toEqual(new Date("2026-12-16T10:15:00Z"));
    expect(fresh.OR.map((row: { paymentRef: { startsWith: string } }) => row.paymentRef.startsWith)).toEqual(["cf_", "pp_", "pu_", "cs_"]);
  });
});
