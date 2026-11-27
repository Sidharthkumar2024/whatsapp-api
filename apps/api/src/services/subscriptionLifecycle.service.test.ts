import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Prisma } from "@nexaflow/db";

const mocks = vi.hoisted(() => ({
  candidates: vi.fn(), transition: vi.fn(), transaction: vi.fn(), queue: vi.fn(), events: vi.fn(), claim: vi.fn(),
  subscription: vi.fn(), replacementPlan: vi.fn(), recipient: vi.fn(), send: vi.fn(),
  lock: vi.fn(), applyDowngrade: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({ prisma: {
  subscription: { findMany: mocks.candidates, findUnique: mocks.subscription, findFirst: mocks.replacementPlan },
  subscriptionLifecycleEmail: { findMany: mocks.events, updateMany: mocks.claim },
  user: { findFirst: mocks.recipient }, $transaction: mocks.transaction,
} }));
vi.mock("./email.service", () => ({ sendEmail: mocks.send }));
vi.mock("./customerPlanLock.service", () => ({ lockTenantPlans: mocks.lock }));
vi.mock("./customerPlanDowngrade.service", () => ({ applyDueFreePlanDowngrade: mocks.applyDowngrade }));

import { buildSubscriptionLifecycleEmail, dispatchSubscriptionLifecycleEmails, expireDirectSubscriptions, queueSubscriptionLifecycleEmail } from "./subscriptionLifecycle.service";

const start = new Date("2026-11-01T03:00:00Z");
const end = new Date("2026-11-15T03:00:00Z");
const beforeExpiry = new Date("2026-11-14T11:00:00Z");
const afterExpiry = new Date("2026-11-15T04:00:00Z");
const subscription = {
  id: "subscription_1", tenantId: "tenant_1", planId: "plan_solo", isTrial: false, status: "ACTIVE",
  currentPeriodStart: start, currentPeriodEnd: end,
  plan: { displayName: "Solo", priceInPaisa: 399900 }, tenant: { type: "DIRECT", parentTenantId: null },
};
const tx = { subscription: { updateMany: mocks.transition }, subscriptionLifecycleEmail: { upsert: mocks.queue } } as unknown as Prisma.TransactionClient;

beforeEach(() => {
  vi.resetAllMocks();
  mocks.transaction.mockImplementation(async callback => callback(tx));
  mocks.transition.mockResolvedValue({ count: 1 });
  mocks.claim.mockResolvedValue({ count: 1 });
  mocks.recipient.mockResolvedValue({ email: "owner@example.test" });
  mocks.subscription.mockResolvedValue(subscription);
});

async function seedEmail(event: "ACTIVATED" | "EXPIRED", now: Date) {
  await queueSubscriptionLifecycleEmail(tx, subscription, event, now);
  const [{ create }] = mocks.queue.mock.calls.at(-1)!;
  mocks.events.mockResolvedValue([{ ...create, attempts: 0 }]);
  return create;
}

describe("direct paid subscription lifecycle", () => {
  it("writes one deterministic event per period and defers an activation before its start", async () => {
    const past = new Date("2026-10-01T00:00:00Z");
    await queueSubscriptionLifecycleEmail(tx, subscription, "ACTIVATED", past);
    await queueSubscriptionLifecycleEmail(tx, subscription, "ACTIVATED", past);
    expect(mocks.queue.mock.calls[0]).toEqual(mocks.queue.mock.calls[1]);
    expect(mocks.queue.mock.calls[0][0]).toMatchObject({ update: {}, create: { availableAt: start, periodEnd: end, event: "ACTIVATED" } });
  });

  it.each([
    { ...subscription, isTrial: true },
    { ...subscription, plan: { displayName: "Free Forever", priceInPaisa: 0 } },
    { ...subscription, tenant: { type: "BUSINESS", parentTenantId: "partner_1" } },
  ])("omits free, trial and partner activations", async row => {
    await queueSubscriptionLifecycleEmail(tx, row, "ACTIVATED", beforeExpiry);
    expect(mocks.queue).not.toHaveBeenCalled();
  });

  it("expires the exact active period before recording an expiry email", async () => {
    mocks.candidates.mockResolvedValue([subscription]);
    await expireDirectSubscriptions(afterExpiry);
    expect(mocks.candidates).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({
      status: "ACTIVE", isTrial: false, currentPeriodEnd: { lte: afterExpiry },
      plan: { priceInPaisa: { gt: 0 } }, tenant: { type: "DIRECT", parentTenantId: null },
    }) }));
    expect(mocks.transition).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ status: "ACTIVE", currentPeriodEnd: end, tenantId: subscription.tenantId }),
      data: { status: "EXPIRED" },
    }));
    expect(mocks.queue).toHaveBeenCalledTimes(1);
  });

  it("omits expiry mail when another operation renewed or expired the row first", async () => {
    mocks.candidates.mockResolvedValue([subscription]);
    mocks.transition.mockResolvedValue({ count: 0 });
    await expireDirectSubscriptions(afterExpiry);
    expect(mocks.queue).not.toHaveBeenCalled();
  });

  it("applies a due Free plan in the same locked expiry transaction without a stale renewal notice", async () => {
    mocks.candidates.mockResolvedValue([subscription]);
    mocks.applyDowngrade.mockResolvedValue(true);
    await expireDirectSubscriptions(afterExpiry);
    expect(mocks.lock).toHaveBeenCalledWith(tx, subscription.tenantId);
    expect(mocks.applyDowngrade).toHaveBeenCalledWith(tx, subscription, afterExpiry);
    expect(mocks.queue).not.toHaveBeenCalled();
  });

  it("sends activation once to the verified workspace administrator from a claimed event", async () => {
    const event = await seedEmail("ACTIVATED", beforeExpiry);
    mocks.claim.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });
    await dispatchSubscriptionLifecycleEmails(beforeExpiry);
    await dispatchSubscriptionLifecycleEmails(beforeExpiry);
    expect(mocks.recipient).toHaveBeenCalledWith(expect.objectContaining({ where: {
      tenantId: subscription.tenantId, role: "BUSINESS_ADMIN", status: "ACTIVE", emailVerified: { not: null },
    } }));
    expect(mocks.send).toHaveBeenCalledTimes(1);
    expect(mocks.send).toHaveBeenCalledWith(expect.objectContaining({
      to: "owner@example.test", subject: "Your Nexa Flow plan is active", tenantId: subscription.tenantId,
      requireDelivery: true, idempotencyKey: `subscription-${event.id}`,
    }));
    expect(mocks.claim).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ outcome: "ACCEPTED" }) }));
  });

  it("suppresses an expiry after another paid plan activates", async () => {
    await seedEmail("EXPIRED", afterExpiry);
    mocks.subscription.mockResolvedValue({ ...subscription, status: "EXPIRED" });
    mocks.replacementPlan.mockResolvedValue({ id: "renewed" });
    await dispatchSubscriptionLifecycleEmails(afterExpiry);
    expect(mocks.send).not.toHaveBeenCalled();
    expect(mocks.claim).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ outcome: "SUPERSEDED" }) }));
  });

  it("emails actual expiry and retains a failed delivery for retry with the same identity", async () => {
    const event = await seedEmail("EXPIRED", afterExpiry);
    mocks.subscription.mockResolvedValue({ ...subscription, status: "EXPIRED" });
    mocks.send.mockRejectedValueOnce(new Error("temporary"));
    const warning = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await dispatchSubscriptionLifecycleEmails(afterExpiry);
    warning.mockRestore();

    expect(mocks.send).toHaveBeenCalledWith(expect.objectContaining({ subject: "Your Nexa Flow plan has expired", idempotencyKey: `subscription-${event.id}` }));
    expect(mocks.claim).toHaveBeenCalledWith(expect.objectContaining({ data: {
      claimedAt: null, availableAt: new Date(afterExpiry.getTime() + 300_000), outcome: "RETRY",
    } }));
  });

  it("does not imply that manual activation confirmed a payment", () => {
    expect(buildSubscriptionLifecycleEmail("ACTIVATED", "Solo", end).text).not.toMatch(/payment|purchase|receipt/i);
  });
});
