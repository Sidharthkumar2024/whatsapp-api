import { describe, expect, it } from "vitest";
import {
  buildWebchatWidgetJs,
  normalizeWidgetOptions,
  widgetForeground,
} from "./webchatWidget.service";

describe("normalizeWidgetOptions", () => {
  it("applies defaults", () => {
    const o = normalizeWidgetOptions();
    expect(o.title).toBe("Let's Chat!");
    expect(o.color).toBe("#2c6b46");
    expect(o.position).toBe("right");
    expect(o.icon).toBe("chat");
    expect(normalizeWidgetOptions({ title: "   " }).title).toBe("Let's Chat!");
  });

  it("accepts only the built-in launcher icons and keeps scripts out of config", () => {
    for (const icon of ["chat", "help", "support", "sparkles"] as const) expect(normalizeWidgetOptions({ icon }).icon).toBe(icon);
    // @ts-expect-error external input is normalized defensively
    expect(normalizeWidgetOptions({ icon: '<img onerror="alert(1)">' }).icon).toBe("chat");
  });

  it("rejects a non-hex color and falls back to the default", () => {
    expect(normalizeWidgetOptions({ color: "red; }" }).color).toBe("#2c6b46");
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
    for (const color of ["#abcde", "#abcdef0"]) expect(normalizeWidgetOptions({ color }).color).toBe("#2c6b46");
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

describe("pre-chat connection", () => {
  async function mount(ok = true, { stored = {} as Record<string, string>, history = [] as unknown[] } = {}) {
    const { runInNewContext } = await import("node:vm");
    const nodes: ElementStub[] = [];
    class ElementStub {
      style: Record<string, string> = {};
      children: ElementStub[] = [];
      listeners: Record<string, (event: { preventDefault(): void }) => void> = {};
      value = "";
      textContent = "";
      type = "";
      disabled = false;
      parentNode: ElementStub | null = null;
      attributes: Record<string, string> = {};
      appendChild(child: ElementStub) { this.children.push(child); child.parentNode = this; }
      setAttribute(key: string, value: string) { this.attributes[key] = value; }
      addEventListener(key: string, callback: (event: { preventDefault(): void }) => void) { this.listeners[key] = callback; }
      focus() {}
      querySelectorAll() { return []; }
      remove() {}
      removeAttribute(key: string) { delete this.attributes[key]; }
    }
    const fetches: { url: string; body?: string }[] = [];
    const body = new ElementStub();
    runInNewContext(buildWebchatWidgetJs("tenant-prechat"), {
      window: { addEventListener() {} }, crypto: { randomUUID: () => "test-request-id" },
      document: { addEventListener() {}, hidden: false, body, currentScript: { src: "https://api.example.com/widget.js", hasAttribute: () => false }, createElement: () => { const node = new ElementStub(); nodes.push(node); return node; } },
      localStorage: { getItem: (key: string) => stored[key] ?? null, setItem: (key: string, value: string) => { stored[key] = value; } }, URL,
      setInterval: () => 1, clearInterval() {}, setTimeout, clearTimeout,
      fetch: async (url: string, init?: { body: string }) => { fetches.push({ url, body: init?.body }); return { ok, json: async () => ({ data: init ? { messageId: "created-message" } : history }) }; },
    });
    const name = nodes.find(node => node.type === "text" && node !== nodes.find(n => n.attributes["aria-label"]))!;
    const phone = nodes.find(node => node.type === "tel")!;
    const connect = nodes.find(node => node.textContent === "Connect")!;
    const intro = connect.parentNode!;
    const event = { preventDefault() {} };
    return { nodes, stored, fetches, name, phone, connect, intro, event };
  }

  it("requires valid visitor details and posts them before opening the conversation", async () => {
    const w = await mount();
    expect(w.connect.disabled).toBe(true);
    expect(w.fetches).toHaveLength(0);
    w.nodes.find(node => node.attributes["aria-expanded"] !== undefined)!.listeners.click(w.event);
    w.name.value = "Visitor"; w.phone.value = "+1 202 555 0123";
    w.phone.listeners.input(w.event);
    expect(w.connect.disabled).toBe(false);
    w.intro.listeners.submit(w.event);
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(JSON.parse(w.fetches[0].body!)).toMatchObject({ name: "Visitor", sessionId: "s_test-request-id", text: "Live chat enquiry — Visitor | Phone: +1 202 555 0123" });
    expect(w.intro.style.display).toBe("none");
    expect(w.fetches[1].url).toContain("/messages?sessionId=");
  });

  const key = "nxwebchat:tenant-prechat";
  const open = (w: Awaited<ReturnType<typeof mount>>) => w.nodes.find(node => node.attributes["aria-expanded"] !== undefined)!.listeners.click(w.event);
  const settle = () => new Promise(resolve => setTimeout(resolve, 0));
  const reply = { id: "r1", from: "business", text: "Your order has shipped", at: "2026-12-20T10:00:00.000Z" };

  it("restores the conversation for a connected visitor after a reload", async () => {
    const first = await mount();
    first.name.value = "Visitor"; first.phone.value = "2025550123"; first.phone.listeners.input(first.event);
    first.intro.listeners.submit(first.event);
    await settle();
    const again = await mount(true, { stored: first.stored, history: [reply] });
    open(again); await settle();
    expect(again.intro.style.display).toBe("none");
    expect(again.nodes.some(node => node.textContent === reply.text)).toBe(true);
    expect(again.fetches.every(({ body }) => body === undefined)).toBe(true);
  });

  it("recognizes conversations started before the connected flag was saved", async () => {
    const w = await mount(true, { stored: { [key]: "session-123" }, history: [{ ...reply, id: "v1", from: "visitor", text: "Hello" }, reply] });
    open(w); await settle(); await settle();
    expect(w.intro.style.display).toBe("none");
    expect(w.stored[`${key}:connected`]).toBe("1");
  });

  it("still asks a returning visitor without a conversation for details", async () => {
    const w = await mount(true, { stored: { [key]: "session-123" } });
    open(w); await settle(); await settle();
    expect(w.intro.style.display).toBe("flex");
    expect(w.stored[`${key}:connected`]).toBeUndefined();
  });

  it("keeps the form available after a failed connection", async () => {
    const w = await mount(false);
    w.name.value = "Visitor"; w.phone.value = "invalid";
    w.phone.listeners.input(w.event);
    expect(w.connect.disabled).toBe(true);
    w.phone.value = "2025550123"; w.phone.listeners.input(w.event);
    w.intro.listeners.submit(w.event);
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(w.intro.style.display).toBe("flex");
    expect(w.nodes.some(node => node.textContent === "Unable to connect. Please try again.")).toBe(true);
    expect(w.connect.disabled).toBe(false);
    expect(w.fetches).toHaveLength(1);
  });
});
