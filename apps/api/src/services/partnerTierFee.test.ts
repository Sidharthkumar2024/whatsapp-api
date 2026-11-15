import { describe, expect, it, vi } from "vitest";

vi.mock("./wallet.service", () => ({ applyWalletEntryInTransaction: vi.fn() }));

import { FEE_GRACE_DAYS, tierFeeStatus } from "./partnerProgram.service";

const tier = { feePaise: 1_999_900, termMonths: 12 };
const now = new Date("2026-11-12T00:00:00Z");
const days = (n: number) => new Date(now.getTime() + n * 86_400_000);

describe("tierFeeStatus", () => {
  it("has nothing due for free tiers", () => {
    expect(tierFeeStatus({ feePaise: 0, termMonths: 12 }, null, now)).toMatchObject({ overdue: false, canPay: false });
    expect(tierFeeStatus(null, null, now)).toMatchObject({ overdue: false, canPay: false });
  });

  it("gives a new paid tier a grace period before the first fee", () => {
    expect(tierFeeStatus(tier, null, now, days(-(FEE_GRACE_DAYS - 1)))).toMatchObject({ overdue: false, canPay: true });
    expect(tierFeeStatus(tier, null, now, days(-FEE_GRACE_DAYS))).toMatchObject({ overdue: true, canPay: true });
  });

  it("lets a paid partner renew only in the last 30 days, extending from the paid date", () => {
    expect(tierFeeStatus(tier, days(60), now)).toMatchObject({ overdue: false, canPay: false });
    const early = tierFeeStatus(tier, days(20), now);
    expect(early).toMatchObject({ overdue: false, canPay: true });
    expect(early.nextPaidUntil!.toISOString()).toBe("2027-12-02T00:00:00.000Z");
  });

  it("restarts the term from today once it has lapsed", () => {
    const lapsed = tierFeeStatus(tier, days(-10), now);
    expect(lapsed).toMatchObject({ overdue: true, canPay: true });
    expect(lapsed.nextPaidUntil!.toISOString()).toBe("2027-11-12T00:00:00.000Z");
  });
});
