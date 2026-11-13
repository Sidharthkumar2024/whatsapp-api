import { afterEach, describe, expect, it, vi } from "vitest";
import { getMetaCommercePreferences, updateMetaCommercePreferences } from "./commerceCatalogMeta.service";

const { resolveIdentity } = vi.hoisted(() => ({ resolveIdentity: vi.fn() }));
vi.mock("./wabaNumber.service", () => ({ resolveSendIdentity: resolveIdentity }));

afterEach(() => {
  vi.unstubAllGlobals();
  resolveIdentity.mockReset();
});

describe("Meta commerce settings", () => {
  it("uses only the selected tenant-bound number and sends false values explicitly", async () => {
    resolveIdentity.mockResolvedValue({ phoneNumberId: "selected-phone", accessToken: "fixture" });
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json({ success: true }))
      .mockResolvedValueOnce(Response.json({ data: [{ is_catalog_visible: true, is_cart_enabled: false }] }));
    vi.stubGlobal("fetch", fetch);
    await expect(updateMetaCommercePreferences("tenant-a", "number-a", { catalogVisible: true, cartEnabled: false }))
      .resolves.toEqual({ catalogVisible: true, cartEnabled: false });
    expect(resolveIdentity).toHaveBeenCalledWith("tenant-a", "number-a");
    expect(fetch).toHaveBeenNthCalledWith(1, expect.stringMatching(/selected-phone\/whatsapp_commerce_settings\?is_catalog_visible=true&is_cart_enabled=false$/), expect.objectContaining({ method: "POST", headers: { Authorization: "Bearer fixture" } }));
    expect(fetch).toHaveBeenNthCalledWith(2, expect.stringMatching(/selected-phone\/whatsapp_commerce_settings$/), expect.objectContaining({ redirect: "error" }));
  });

  it("does not call Meta for an inaccessible number or guess unset preferences", async () => {
    resolveIdentity.mockResolvedValueOnce(null).mockResolvedValueOnce({ phoneNumberId: "selected-phone", accessToken: "fixture" });
    const fetch = vi.fn().mockResolvedValue(Response.json({ data: [] }));
    vi.stubGlobal("fetch", fetch);
    await expect(getMetaCommercePreferences("other-tenant", "number-a")).rejects.toThrow(/connected WhatsApp number/);
    expect(fetch).not.toHaveBeenCalled();
    await expect(getMetaCommercePreferences("tenant-a", "number-a")).rejects.toThrow(/did not return/);
  });
});
