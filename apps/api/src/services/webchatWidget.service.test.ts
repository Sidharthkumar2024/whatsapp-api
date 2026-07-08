import { describe, expect, it } from "vitest";
import {
  buildWebchatWidgetJs,
  normalizeWidgetOptions,
} from "./webchatWidget.service";

describe("normalizeWidgetOptions", () => {
  it("applies defaults", () => {
    const o = normalizeWidgetOptions();
    expect(o.title).toBe("Chat with us");
    expect(o.color).toBe("#6366f1");
    expect(o.position).toBe("right");
  });

  it("rejects a non-hex color and falls back to the default", () => {
    expect(normalizeWidgetOptions({ color: "red; }" }).color).toBe("#6366f1");
    expect(normalizeWidgetOptions({ color: "#ff0000" }).color).toBe("#ff0000");
  });

  it("clamps position to left/right", () => {
    expect(normalizeWidgetOptions({ position: "left" }).position).toBe("left");
    // @ts-expect-error invalid value coerced to default
    expect(normalizeWidgetOptions({ position: "top" }).position).toBe("right");
  });
});

describe("buildWebchatWidgetJs", () => {
  const js = buildWebchatWidgetJs("tenant-123", { title: "Support" });

  it("targets the tenant's public webchat endpoints", () => {
    expect(js).toContain("/api/v1/public/webchat/");
    expect(js).toContain("/message");
    expect(js).toContain("/messages?sessionId=");
  });

  it("embeds the tenant id and config as JSON (injection-safe)", () => {
    expect(js).toContain('"tenantId":"tenant-123"');
    expect(js).toContain('"title":"Support"');
  });

  it("derives the API origin from the script's own src", () => {
    expect(js).toContain("document.currentScript");
    expect(js).toContain("new URL(script.src).origin");
  });

  it("persists a per-visitor session id in localStorage", () => {
    expect(js).toContain("localStorage");
    expect(js).toContain("nxwebchat:");
  });

  it("opens a live SSE stream with the poll as fallback", () => {
    expect(js).toContain("EventSource");
    expect(js).toContain("/stream?sessionId=");
  });

  it("renders a transient typing indicator on typing events", () => {
    expect(js).toContain('"typing"');
    expect(js).toContain("showTyping");
  });

  it("JSON-escapes a malicious tenant id (no code break-out)", () => {
    const evil = buildWebchatWidgetJs('"};alert(1);//', {});
    // The value is JSON-encoded, so the injected quote is backslash-escaped —
    // it stays inside the string literal rather than closing the object.
    expect(evil).toContain('\\"};alert(1);//');
    // The un-escaped break-out sequence never appears.
    expect(evil).not.toContain('{"tenantId":""};alert(1)');
  });
});
