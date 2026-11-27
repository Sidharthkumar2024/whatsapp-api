import type { Prisma } from "@nexaflow/db";
import { describe, expect, it, vi } from "vitest";
import {
  buildInvoiceNumber,
  createInvoiceForPlanCheckout,
  formatInvoiceMonthPrefix,
  nextInvoiceSequence,
} from "./invoice.service";

describe("createInvoiceForPlanCheckout", () => {
  const input = {
    planCheckoutId: "checkout-1", tenantId: "tenant-1", subscriptionId: "subscription-1",
    amountInPaisa: 11800, subtotalInPaisa: 10000, taxInPaisa: 1800, currency: "INR", paidAt: new Date("2026-06-15T12:00:00Z"),
  };

  it("records verified charges and billing details in the caller's transaction", async () => {
    const created = { id: "invoice-1", paidAt: input.paidAt };
    const tx = {
      $executeRaw: vi.fn(), $queryRaw: vi.fn().mockResolvedValue([{ seq: 2n }]),
      invoice: { findFirst: vi.fn(), create: vi.fn().mockResolvedValue(created) },
      invoiceCurrency: { create: vi.fn() },
      platformSetting: { findUnique: vi.fn() }, tenant: { findUnique: vi.fn().mockResolvedValue({ name: "Workspace A" }) },
      customerInvoiceProfile: { findUnique: vi.fn().mockResolvedValue({ gstin: "27ABCDE1234F1Z5" }) },
    };
    expect(await createInvoiceForPlanCheckout(tx as unknown as Prisma.TransactionClient, input)).toBe(created);
    expect(tx.$executeRaw).toHaveBeenCalledTimes(2);
    expect(tx.invoice.findFirst).toHaveBeenCalledWith({ where: { tenantId: "tenant-1", planCheckoutId: "checkout-1" } });
    expect(tx.invoice.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      ...input, status: "paid",
      renderSnapshot: expect.objectContaining({ tenantName: "Workspace A", gstin: "27ABCDE1234F1Z5" }),
    }) });
    expect(tx.invoiceCurrency.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      source: "plan_checkout", amountMinor: 11800, subtotalMinor: 10000, taxMinor: 1800,
      snapshotJson: expect.objectContaining({ planCheckoutId: "checkout-1" }),
    }) });
  });

  it("reuses an existing checkout invoice and rejects a mismatched total", async () => {
    const existing = { id: "invoice-1" };
    const tx = { $executeRaw: vi.fn(), invoice: { findFirst: vi.fn().mockResolvedValue(existing), create: vi.fn() } };
    expect(await createInvoiceForPlanCheckout(tx as unknown as Prisma.TransactionClient, input)).toBe(existing);
    expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
    expect(tx.invoice.create).not.toHaveBeenCalled();
    await expect(createInvoiceForPlanCheckout(tx as unknown as Prisma.TransactionClient, { ...input, taxInPaisa: 200 }))
      .rejects.toMatchObject({ statusCode: 409 });
    expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
  });
});

describe("formatInvoiceMonthPrefix", () => {
  it("formats a typical date as YYMM", () => {
    expect(formatInvoiceMonthPrefix(new Date("2026-06-15T12:00:00Z"))).toBe(
      "2606",
    );
  });

  it("pads single-digit months", () => {
    expect(formatInvoiceMonthPrefix(new Date("2026-01-01T00:00:00Z"))).toBe(
      "2601",
    );
  });

  it("uses UTC, not local time (no off-by-one near month boundary)", () => {
    // 2026-07-01 00:30 UTC is still July UTC even if local is June.
    expect(formatInvoiceMonthPrefix(new Date("2026-07-01T00:30:00Z"))).toBe(
      "2607",
    );
  });

  it("uses two-digit year (wraps 2099→99, 2100→00)", () => {
    expect(formatInvoiceMonthPrefix(new Date("2099-06-15T12:00:00Z"))).toBe(
      "9906",
    );
    expect(formatInvoiceMonthPrefix(new Date("2100-06-15T12:00:00Z"))).toBe(
      "0006",
    );
  });
});

describe("buildInvoiceNumber", () => {
  it("builds INV-YYMM-NNNN with zero-padded seq", () => {
    expect(buildInvoiceNumber("2606", 1)).toBe("INV-2606-0001");
    expect(buildInvoiceNumber("2606", 42)).toBe("INV-2606-0042");
    expect(buildInvoiceNumber("2606", 1234)).toBe("INV-2606-1234");
  });

  it("rejects sub-1 sequence numbers", () => {
    expect(() => buildInvoiceNumber("2606", 0)).toThrow(/positive/i);
    expect(() => buildInvoiceNumber("2606", -1)).toThrow(/positive/i);
  });

  it("rejects fractional sequence numbers", () => {
    expect(() => buildInvoiceNumber("2606", 1.5)).toThrow(/positive/i);
  });

  it("rejects badly-formatted month prefix", () => {
    expect(() => buildInvoiceNumber("26-06", 1)).toThrow(/4 digits/i);
    expect(() => buildInvoiceNumber("266", 1)).toThrow(/4 digits/i);
    expect(() => buildInvoiceNumber("abcd", 1)).toThrow(/4 digits/i);
  });

  it("handles seq beyond 9999 (just longer, still lex-orderable past 9999 by length)", () => {
    expect(buildInvoiceNumber("2606", 10_000)).toBe("INV-2606-10000");
  });
});

describe("nextInvoiceSequence", () => {
  it("returns 1 when no existing invoices match", () => {
    expect(
      nextInvoiceSequence({
        monthPrefix: "2606",
        existingNumbers: [],
      }),
    ).toBe(1);
  });

  it("returns max+1 when invoices already exist for this month", () => {
    expect(
      nextInvoiceSequence({
        monthPrefix: "2606",
        existingNumbers: ["INV-2606-0001", "INV-2606-0002", "INV-2606-0003"],
      }),
    ).toBe(4);
  });

  it("ignores invoices from other months", () => {
    expect(
      nextInvoiceSequence({
        monthPrefix: "2606",
        existingNumbers: ["INV-2605-0099", "INV-2607-0001"],
      }),
    ).toBe(1);
  });

  it("ignores malformed invoice numbers gracefully", () => {
    expect(
      nextInvoiceSequence({
        monthPrefix: "2606",
        existingNumbers: [
          "INV-2606-0042",
          "garbage",
          "INV-2606-not-a-number",
          "OLD-FORMAT-100",
        ],
      }),
    ).toBe(43);
  });

  it("survives gaps in the sequence (returns max+1, not gap-fill)", () => {
    // We do NOT reuse gaps — finance teams find that confusing.
    expect(
      nextInvoiceSequence({
        monthPrefix: "2606",
        existingNumbers: ["INV-2606-0001", "INV-2606-0005"],
      }),
    ).toBe(6);
  });

  it("doesn't underflow on prefix-only false-match", () => {
    // "INV-26060" isn't a 2606 invoice — the dash boundary matters.
    expect(
      nextInvoiceSequence({
        monthPrefix: "2606",
        existingNumbers: ["INV-26060-0001"],
      }),
    ).toBe(1);
  });
});
