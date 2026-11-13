import { afterEach, expect, it, vi } from "vitest";
import { listMetaPaymentConfigurations } from "./commercePaymentConfigurations.service";

const mocks = vi.hoisted(() => ({ findNumber: vi.fn(), resolveIdentity: vi.fn(), verifyPhone: vi.fn() }));
vi.mock("@nexaflow/db", () => ({ prisma: { wabaNumber: { findFirst: mocks.findNumber } } }));
vi.mock("./wabaNumber.service", () => ({ resolveSendIdentity: mocks.resolveIdentity }));
vi.mock("./whatsapp/metaPhoneAccess", () => ({ verifyMetaWhatsAppPhone: mocks.verifyPhone }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

it("reads the selected number's verified WABA and follows cursors on the Meta endpoint", async () => {
  mocks.findNumber.mockResolvedValue({ phoneNumberId: "phone", wabaId: "waba", status: "ACTIVE" });
  mocks.resolveIdentity.mockResolvedValue({ phoneNumberId: "phone", accessToken: "fixture" });
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json({
      data: [{ provider_name: "Razorpay", configuration_name: "Shop checkout", status: "Active" }, { provider_name: "upi_vpa" }],
      paging: { next: "https://example.test/untrusted", cursors: { after: "next-page" } },
    }))
    .mockResolvedValueOnce(Response.json({ data: [{ provider_name: "payu", configuration_name: "Storefront", status: "Needs_Testing" }, { provider_name: "payu", configuration_name: "Future", status: "unrecognized" }] }));
  vi.stubGlobal("fetch", fetch);

  await expect(listMetaPaymentConfigurations("tenant-a", "number-a")).resolves.toEqual({
    configurations: [
      { provider: "razorpay", name: "Shop checkout", status: "active" },
      { provider: "payu", name: "Storefront", status: "needs_testing" },
      { provider: "payu", name: "Future", status: "unknown" },
    ],
  });
  expect(mocks.findNumber).toHaveBeenCalledWith(expect.objectContaining({ where: { tenantId: "tenant-a", id: "number-a" } }));
  expect(mocks.verifyPhone).toHaveBeenCalledWith({ phoneNumberId: "phone", wabaId: "waba", accessToken: "fixture" });
  expect(fetch).toHaveBeenNthCalledWith(2, expect.stringMatching(/\/waba\/payment_configurations\?limit=100&after=next-page$/), expect.objectContaining({ headers: { Authorization: "Bearer fixture" }, redirect: "error" }));
});

it("denies a missing number and reports Meta authorization failures without provider details", async () => {
  mocks.findNumber.mockResolvedValueOnce(null).mockResolvedValue({ phoneNumberId: "phone", wabaId: "waba", status: "ACTIVE" });
  mocks.resolveIdentity.mockResolvedValue({ phoneNumberId: "phone", accessToken: "fixture" });
  const fetch = vi.fn().mockResolvedValue(Response.json({ error: { code: 190, message: "raw provider detail" } }, { status: 400 }));
  vi.stubGlobal("fetch", fetch);

  await expect(listMetaPaymentConfigurations("other-tenant", "number-a")).rejects.toMatchObject({ statusCode: 404 });
  expect(fetch).not.toHaveBeenCalled();
  await expect(listMetaPaymentConfigurations("tenant-a", "number-a")).rejects.toMatchObject({ statusCode: 403, message: expect.stringContaining("Check the account in WhatsApp Manager") });
});
