import { describe, expect, it } from "vitest";
import {
  buildWebchatWidgetJs,
  normalizeWidgetOptions,
  widgetForeground,
} from "./webchatWidget.service";

describe("normalizeWidgetOptions", () => {
  it("applies defaults", () => {
    const o = normalizeWidgetOptions();
    expect(o.title).toBe("Chat with us");
    expect(o.color).toBe("#6366f1");
    expect(o.position).toBe("right");
    expect(o.icon).toBe("chat");
    expect(normalizeWidgetOptions({ title: "   " }).title).toBe("Chat with us");
  });

  it("accepts only the built-in launcher icons and keeps scripts out of config", () => {
    for (const icon of ["chat", "help", "support", "sparkles"] as const) expect(normalizeWidgetOptions({ icon }).icon).toBe(icon);
    // @ts-expect-error external input is normalized defensively
    expect(normalizeWidgetOptions({ icon: '<img onerror="alert(1)">' }).icon).toBe("chat");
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

  it("normalizes valid short/alpha colors and rejects invalid CSS lengths", () => {
    expect(normalizeWidgetOptions({ color: "#abc" }).color).toBe("#aabbcc");
    expect(normalizeWidgetOptions({ color: "#0000" }).color).toBe("#ffffff");
    expect(normalizeWidgetOptions({ color: "#00000080" }).color).toBe("#7f7f7f");
    for (const color of ["#abcde", "#abcdef0"]) expect(normalizeWidgetOptions({ color }).color).toBe("#6366f1");
  });

  it("keeps custom-colored text readable throughout the RGB range", () => {
    const luminance = (hex: string) => [1, 3, 5].reduce((sum, offset, index) => {
      const channel = parseInt(hex.slice(offset, offset + 2), 16) / 255;
      return sum + (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4) * [0.2126, 0.7152, 0.0722][index];
    }, 0);
    for (let red = 0; red <= 255; red += 17) for (let green = 0; green <= 255; green += 17) for (let blue = 0; blue <= 255; blue += 17) {
      const color = `#${[red, green, blue].map((value) => value.toString(16).padStart(2, "0")).join("")}`;
      const fg = luminance(widgetForeground(color)), bg = luminance(color);
      expect((Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05)).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe("buildWebchatWidgetJs", () => {
  const js = buildWebchatWidgetJs("tenant-123", { title: "Support" });

  it("advances the poll cursor on seen rows before dedupe, without moving backwards", () => {
    const renderSource = js.slice(js.indexOf("  function render(m){"), js.indexOf("  function fetchMessages(){"));
    const exercise = new Function(`${renderSource}\nvar since = '2026-12-01T12:00:00.000Z', seen = { old: true }, rendered = {}, shown = [];\nfunction hideTyping(){} function showTyping(){} function bubble(from,text){shown.push(text);}\nrender({id:'old',at:'2026-11-30T12:00:00.000Z',cursorAt:'2026-12-01T12:01:00.000Z'});\nrender({id:'new',text:'Confirmed reply',at:'2026-12-01T12:01:01.000Z'});\nrender({id:'old',cursorAt:'2026-12-01T12:00:01.000Z'});\nreturn {since,shown};`);
    expect(exercise()).toEqual({ since: "2026-12-01T12:01:01.000Z", shown: ["Confirmed reply"] });
  });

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
