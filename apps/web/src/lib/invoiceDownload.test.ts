import { describe, expect, it } from "vitest";
import {
  buildInvoicePdfDownloadUrl,
  invoicePdfFileName,
} from "./invoiceDownload";

describe("buildInvoicePdfDownloadUrl", () => {
  it("builds an API URL for the customer invoice PDF route", () => {
    expect(
      buildInvoicePdfDownloadUrl("http://localhost:3001", "inv_123"),
    ).toBe("http://localhost:3001/api/v1/customer/wallets/invoices/inv_123/pdf");
  });

  it("does not duplicate trailing slashes from the API base", () => {
    expect(
      buildInvoicePdfDownloadUrl("https://api.example.com/", "inv_123"),
    ).toBe("https://api.example.com/api/v1/customer/wallets/invoices/inv_123/pdf");
  });

  it("encodes invoice ids before placing them in the path", () => {
    expect(buildInvoicePdfDownloadUrl("/proxy", "inv 123")).toBe(
      "/proxy/api/v1/customer/wallets/invoices/inv%20123/pdf",
    );
  });
});

describe("invoicePdfFileName", () => {
  it("uses the invoice number as a PDF filename", () => {
    expect(invoicePdfFileName("INV-2606-0001")).toBe("INV-2606-0001.pdf");
  });

  it("sanitizes unsafe filename characters", () => {
    expect(invoicePdfFileName("INV/2606 0001")).toBe("INV_2606_0001.pdf");
  });

  it("falls back when the invoice number is missing", () => {
    expect(invoicePdfFileName(null)).toBe("invoice.pdf");
  });
});
