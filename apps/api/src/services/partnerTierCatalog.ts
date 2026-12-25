/**
 * Partner program terms (ADR-154). `previous` is what the tiers were first
 * published with: the publisher only changes a tier still on those terms.
 * Amounts are in paise, before GST.
 */
const discounts = [{ minPaidCustomers: 50, percent: 10 }, { minPaidCustomers: 100, percent: 20 }];
const base = { termMonths: 12, maxTrials: 10, trialDays: 3, referralPercent: 0, referralMonths: 12, volumeDiscounts: discounts, isActive: true };

export const PARTNER_TIER_TERMS = [
  {
    code: "REFERRAL",
    create: { ...base, name: "Referral", description: "Refer businesses and earn a share of what they pay.", whiteLabel: false, sortOrder: 1, feePaise: 0, maxTrials: 0, volumeDiscounts: [], conditions: "Payout above ₹1,000.", basicPricePaise: 0, fullPricePaise: 0, freeAccounts: 0 },
    previous: { referralPercent: 20 },
    next: { referralPercent: 20 },
  },
  {
    code: "RESELLER",
    create: { ...base, name: "Reseller", description: "Sell Nexadly under the Nexadly brand and manage your customers.", whiteLabel: false, sortOrder: 2, feePaise: 0, basicPricePaise: 180_000, fullPricePaise: 280_000, freeAccounts: 0 },
    previous: { trialDays: 3 },
    next: { trialDays: 7 },
  },
  {
    code: "FREE_WHITE_LABEL",
    create: { ...base, name: "Free white-label", description: "Your brand and domain with no platform fee.", whiteLabel: true, sortOrder: 3, feePaise: 0, basicPricePaise: 200_000, fullPricePaise: 300_000, freeAccounts: 0, conditions: "3 paid customers in the first 3 months, then at least 1 live paid customer." },
    previous: { trialDays: 3 },
    next: { trialDays: 7 },
  },
  {
    code: "PAID_WHITE_LABEL",
    create: { ...base, name: "Paid white-label", description: "Your brand and domain, lower account prices and included accounts.", whiteLabel: true, sortOrder: 4, feePaise: 1_999_900, basicPricePaise: 150_000, fullPricePaise: 250_000, freeAccounts: 10 },
    previous: { trialDays: 3, includedFullAccounts: 0 },
    next: { trialDays: 7, includedFullAccounts: 2 },
  },
  {
    code: "WHITE_LABEL_2_YEAR",
    create: { ...base, name: "2-year white-label", description: "Two years of white-label at the lowest account prices, with included accounts.", whiteLabel: true, sortOrder: 5, feePaise: 3_499_900, termMonths: 24, freeAccounts: 25, conditions: "At least 1 live paid customer." },
    previous: { trialDays: 3, includedFullAccounts: 0, basicPricePaise: 150_000, fullPricePaise: 250_000 },
    next: { trialDays: 7, includedFullAccounts: 5, basicPricePaise: 130_000, fullPricePaise: 230_000 },
  },
] as const;
