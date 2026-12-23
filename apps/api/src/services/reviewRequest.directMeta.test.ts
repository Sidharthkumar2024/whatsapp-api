import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mock = vi.hoisted(() => ({
  tenant: vi.fn(),
  templates: vi.fn(),
  channel: vi.fn(),
  centralSender: vi.fn(),
}));

vi.mock("@nexaflow/db", async (importOriginal) => ({
  ...await importOriginal<typeof import("@nexaflow/db")>(),
  prisma: {
    tenant: { findUnique: mock.tenant },
    whatsAppTemplate: { findMany: mock.templates },
  },
}));
vi.mock("../lib/tokenCrypto", () => ({ decryptTokenIfNeeded: (token: string) => token }));
vi.mock("./channelAvailability.service", () => ({ isChannelAvailable: mock.channel }));
vi.mock("./platformSettings.service", () => ({ getPlatformReviewRequestConfig: mock.centralSender }));
vi.mock("./billing.service", () => ({ resolveMessageCostCredits: vi.fn() }));

import { REVIEW_REQUEST_DESCRIPTION_PREFIX, resolveReviewCampaignSender, resolveReviewSendConfig } from "./reviewRequest.service";

const tenant = {
  id: "tenant-a",
  wabaId: "1000",
  metaBusinessId: "meta-direct:v1:1001",
  wabaPhoneNumber: "2000",
  wabaDisplayPhoneNumber: "+12025550100",
  wabaAccessToken: "workspace-fixture-token",
  wabaTokenExpiresAt: null,
};
const row = {
  id: "local-review-template",
  metaTemplateId: "3000",
  name: "visit_review",
  language: "en",
  bodyText: "Thanks for visiting {{1}}. Write a review at {{2}}.",
  buttons: [],
};
const campaign = {
  tenantId: tenant.id,
  templateId: row.id,
  description: REVIEW_REQUEST_DESCRIPTION_PREFIX + JSON.stringify({
    reviewSender: { wabaId: tenant.wabaId, phoneNumberId: tenant.wabaPhoneNumber },
  }),
};

beforeEach(() => {
  vi.resetAllMocks();
  mock.channel.mockResolvedValue(true);
  mock.tenant.mockResolvedValue(tenant);
  mock.templates.mockResolvedValue([row]);
});
afterEach(() => vi.unstubAllGlobals());

describe("direct Meta review sender", () => {
  it("uses the workspace's verified number and never resolves a central sender", async () => {
    const config = await resolveReviewSendConfig(tenant.id);
    expect(config).toMatchObject({ billing: "META_DIRECT", wabaId: tenant.wabaId, phoneNumberId: tenant.wabaPhoneNumber });
    expect(mock.centralSender).not.toHaveBeenCalled();
    mock.tenant.mockResolvedValue({ ...tenant, metaBusinessId: "1001" });
    await expect(resolveReviewSendConfig(tenant.id)).rejects.toMatchObject({ statusCode: 400 });
    mock.channel.mockResolvedValue(false);
    await expect(resolveReviewSendConfig(tenant.id)).rejects.toMatchObject({ statusCode: 403 });
  });

  it("rejects old batches and refuses to send them from a replacement WhatsApp number", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    await expect(resolveReviewCampaignSender({ ...campaign, description: REVIEW_REQUEST_DESCRIPTION_PREFIX + "{}" })).rejects.toMatchObject({ statusCode: 409 });
    mock.tenant.mockResolvedValue({ ...tenant, wabaPhoneNumber: "2001" });
    await expect(resolveReviewCampaignSender(campaign)).rejects.toMatchObject({ statusCode: 409 });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("requires the same approved template on the connected WABA", async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json({ data: [{ id: "other-id", name: row.name, language: row.language, status: "APPROVED" }] }))
      .mockResolvedValueOnce(Response.json({ data: [{ id: row.metaTemplateId, name: row.name, language: row.language, status: "APPROVED" }] }));
    vi.stubGlobal("fetch", fetch);
    await expect(resolveReviewCampaignSender(campaign)).rejects.toMatchObject({ statusCode: 400 });
    await expect(resolveReviewCampaignSender(campaign)).resolves.toMatchObject({ billing: "META_DIRECT", phoneNumberId: tenant.wabaPhoneNumber });
    expect(mock.templates).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ tenantId: tenant.id, status: "APPROVED" }) }));
    expect(fetch).toHaveBeenCalledWith(expect.stringContaining(`/${tenant.wabaId}/message_templates?`), expect.objectContaining({
      redirect: "error",
      headers: { Authorization: `Bearer ${tenant.wabaAccessToken}` },
    }));
  });
});
