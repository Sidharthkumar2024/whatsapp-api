import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Verify the Meta adapter builds the right interactive "flow" payload for
// WhatsApp Forms. global fetch is mocked.

describe("metaProvider sendFlow", () => {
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

  it("emits an interactive flow payload with the flow action parameters", async () => {
    fetchMock.mockResolvedValue(okResponse({ messages: [{ id: "wamid.flow" }] }));
    const { metaProvider } = await import("./meta");

    const result = await metaProvider.sendFlow({
      phoneNumberId: "PN1",
      accessToken: "tok",
      to: "919999999999",
      body: "Please fill our booking form",
      flowId: "META_FLOW_42",
      flowToken: "tok_abc123",
      ctaLabel: "Fill form",
      footer: "Takes 1 minute",
    });

    expect(result.providerMessageId).toBe("wamid.flow");
    const [, init] = fetchMock.mock.calls[0];
    const body = JSON.parse(init?.body as string);
    expect(body.type).toBe("interactive");
    expect(body.recipient_type).toBe("individual");
    expect(body.interactive.type).toBe("flow");
    expect(body.interactive.body).toEqual({ text: "Please fill our booking form" });
    expect(body.interactive.footer).toEqual({ text: "Takes 1 minute" });
    expect(body.interactive.action.name).toBe("flow");
    expect(body.interactive.action.parameters).toEqual({
      flow_message_version: "3",
      flow_token: "tok_abc123",
      flow_id: "META_FLOW_42",
      flow_cta: "Fill form",
      flow_action: "navigate",
      flow_action_payload: { screen: "FORM" },
    });
  });

  it("adds mode:draft only when requested", async () => {
    fetchMock.mockResolvedValue(okResponse({ messages: [{ id: "wamid.draft" }] }));
    const { metaProvider } = await import("./meta");

    await metaProvider.sendFlow({
      phoneNumberId: "PN1",
      accessToken: "tok",
      to: "919999999999",
      body: "Draft test",
      flowId: "F1",
      flowToken: "t1",
      ctaLabel: "Open",
      screenId: "WELCOME",
      mode: "draft",
    });

    const [, init] = fetchMock.mock.calls[0];
    const body = JSON.parse(init?.body as string);
    expect(body.interactive.action.parameters.mode).toBe("draft");
    expect(body.interactive.action.parameters.flow_action_payload).toEqual({
      screen: "WELCOME",
    });
  });
});
