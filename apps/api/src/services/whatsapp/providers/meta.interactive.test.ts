import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Verify the Meta adapter builds the right interactive payloads (reply
// buttons + single-section list). global fetch is mocked.

describe("metaProvider interactive", () => {
  const originalFetch = global.fetch;
  const fetchMock = vi.fn();

  beforeEach(() => {
    global.fetch = fetchMock as unknown as typeof fetch;
    fetchMock.mockReset();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  function okResponse(body: Record<string, unknown>): Response {
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }

  it("uses the text step's link preview preference and keeps the default disabled", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(okResponse({ messages: [{ id: "wamid.text" }] })));
    const { metaProvider } = await import("./meta");
    const args = { phoneNumberId: "PN1", accessToken: "tok", to: "919999999999", body: "https://example.com" };
    await metaProvider.sendText(args);
    await metaProvider.sendText({ ...args, previewUrl: true });
    expect(fetchMock.mock.calls.map(([, init]) => JSON.parse(init.body).text.preview_url)).toEqual([false, true]);
  });

  it("addresses a username customer by ID and can ask for the phone number", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(okResponse({ messages: [{ id: "wamid.user" }] })));
    const { metaProvider } = await import("./meta");
    const args = { phoneNumberId: "PN1", accessToken: "tok", to: "whatsapp:IN.13491208655302741918", body: "Hi" };
    await metaProvider.sendText(args);
    await metaProvider.sendPhoneRequest!(args);
    const [text, ask] = fetchMock.mock.calls.map(([, init]) => JSON.parse(init.body));
    expect(text).toMatchObject({ recipient: "IN.13491208655302741918", type: "text" });
    expect(text).not.toHaveProperty("to");
    expect(ask.interactive).toEqual({ type: "request_contact_info", body: { text: "Hi" }, action: { name: "request_contact_info" } });
  });

  it("sendButtons emits interactive button payload", async () => {
    fetchMock.mockResolvedValue(okResponse({ messages: [{ id: "wamid.btn" }] }));
    const { metaProvider } = await import("./meta");

    const result = await metaProvider.sendButtons({
      phoneNumberId: "PN1",
      accessToken: "tok",
      to: "919999999999",
      body: "Pick one",
      buttons: [
        { id: "yes", title: "Yes" },
        { id: "no", title: "No" },
      ],
    });

    expect(result.providerMessageId).toBe("wamid.btn");
    const [, init] = fetchMock.mock.calls[0];
    const body = JSON.parse(init?.body as string);
    expect(body.type).toBe("interactive");
    expect(body.interactive.type).toBe("button");
    expect(body.interactive.body).toEqual({ text: "Pick one" });
    expect(body.interactive.action.buttons).toEqual([
      { type: "reply", reply: { id: "yes", title: "Yes" } },
      { type: "reply", reply: { id: "no", title: "No" } },
    ]);
  });

  it("sendList emits a single-section list with rows + open button", async () => {
    fetchMock.mockResolvedValue(okResponse({ messages: [{ id: "wamid.list" }] }));
    const { metaProvider } = await import("./meta");

    await metaProvider.sendList({
      phoneNumberId: "PN1",
      accessToken: "tok",
      to: "919999999999",
      body: "Choose a service",
      buttonLabel: "Menu",
      sectionTitle: "Services",
      rows: [
        { id: "a", title: "Explore", description: "See services" },
        { id: "b", title: "Quote" },
      ],
    });

    const [, init] = fetchMock.mock.calls[0];
    const body = JSON.parse(init?.body as string);
    expect(body.interactive.type).toBe("list");
    expect(body.interactive.action.button).toBe("Menu");
    expect(body.interactive.action.sections).toHaveLength(1);
    expect(body.interactive.action.sections[0]).toEqual({
      title: "Services",
      rows: [
        { id: "a", title: "Explore", description: "See services" },
        { id: "b", title: "Quote" },
      ],
    });
  });

  it("sendCtaUrl emits a cta_url interactive payload", async () => {
    fetchMock.mockResolvedValue(okResponse({ messages: [{ id: "wamid.cta" }] }));
    const { metaProvider } = await import("./meta");

    const result = await metaProvider.sendCtaUrl({
      phoneNumberId: "PN1",
      accessToken: "tok",
      to: "919999999999",
      body: "See our pricing",
      displayText: "Open",
      url: "https://example.com/pricing",
    });

    expect(result.providerMessageId).toBe("wamid.cta");
    const [, init] = fetchMock.mock.calls[0];
    const body = JSON.parse(init?.body as string);
    expect(body.interactive.type).toBe("cta_url");
    expect(body.interactive.body).toEqual({ text: "See our pricing" });
    expect(body.interactive.action).toEqual({
      name: "cta_url",
      parameters: { display_text: "Open", url: "https://example.com/pricing" },
    });
  });

  it("sendCatalog emits a catalog_message payload", async () => {
    fetchMock.mockResolvedValue(okResponse({ messages: [{ id: "wamid.cat" }] }));
    const { metaProvider } = await import("./meta");

    await metaProvider.sendCatalog({
      phoneNumberId: "PN1",
      accessToken: "tok",
      to: "919999999999",
      body: "Browse our catalog",
      thumbnailProductId: "SKU-123",
    });

    const [, init] = fetchMock.mock.calls[0];
    const body = JSON.parse(init?.body as string);
    expect(body.interactive.type).toBe("catalog_message");
    expect(body.interactive.body).toEqual({ text: "Browse our catalog" });
    expect(body.interactive.action).toEqual({
      name: "catalog_message",
      parameters: { thumbnail_product_retailer_id: "SKU-123" },
    });
  });

  it("sendMpm emits a product_list payload with catalog + sections", async () => {
    fetchMock.mockResolvedValue(okResponse({ messages: [{ id: "wamid.mpm" }] }));
    const { metaProvider } = await import("./meta");

    const result = await metaProvider.sendMpm({
      phoneNumberId: "PN1",
      accessToken: "tok",
      to: "919999999999",
      headerText: "Shop with us",
      body: "Browse our products and add to cart:",
      footer: "Prices incl. GST",
      catalogId: "CAT-99",
      sections: [
        { title: "Bestsellers", productRetailerIds: ["SKU-1", "SKU-2"] },
      ],
    });

    expect(result.providerMessageId).toBe("wamid.mpm");
    const [, init] = fetchMock.mock.calls[0];
    const body = JSON.parse(init?.body as string);
    expect(body.type).toBe("interactive");
    expect(body.interactive.type).toBe("product_list");
    expect(body.interactive.header).toEqual({ type: "text", text: "Shop with us" });
    expect(body.interactive.body).toEqual({
      text: "Browse our products and add to cart:",
    });
    expect(body.interactive.footer).toEqual({ text: "Prices incl. GST" });
    expect(body.interactive.action.catalog_id).toBe("CAT-99");
    expect(body.interactive.action.sections).toEqual([
      {
        title: "Bestsellers",
        product_items: [
          { product_retailer_id: "SKU-1" },
          { product_retailer_id: "SKU-2" },
        ],
      },
    ]);
  });

  it("sendOrderDetails emits an order_details payload with minor-unit amounts", async () => {
    fetchMock.mockResolvedValue(okResponse({ messages: [{ id: "wamid.pay" }] }));
    const { metaProvider } = await import("./meta");

    await metaProvider.sendOrderDetails({
      phoneNumberId: "PN1",
      accessToken: "tok",
      to: "919999999999",
      body: "Pay for your plan",
      referenceId: "ord-1",
      currency: "INR",
      paymentConfiguration: "cfg-1",
      items: [{ name: "Pro plan", amount: 499, quantity: 2 }],
    });

    const [, init] = fetchMock.mock.calls[0];
    const body = JSON.parse(init?.body as string);
    expect(body.interactive.type).toBe("order_details");
    expect(body.interactive.action.name).toBe("review_and_pay");
    const params = body.interactive.action.parameters;
    expect(params.reference_id).toBe("ord-1");
    expect(params.payment_configuration).toBe("cfg-1");
    expect(params.currency).toBe("INR");
    // 499 * 100 = 49900 per unit, qty 2 → 99800 total
    expect(params.total_amount).toEqual({ value: 99800, offset: 100 });
    expect(params.order.items[0]).toEqual({
      retailer_id: "item_1",
      name: "Pro plan",
      amount: { value: 49900, offset: 100 },
      quantity: 2,
    });
    expect(params.order.subtotal).toEqual({ value: 99800, offset: 100 });
  });
});
