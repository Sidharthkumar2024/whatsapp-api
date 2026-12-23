import { afterEach, beforeEach, expect, it, vi } from "vitest";

type Script = { src: string; async: boolean; onload: (() => void) | null; onerror: (() => void) | null; remove: ReturnType<typeof vi.fn> };
let scripts: Script[];
let browser: Pick<Window, "FB" | "fbAsyncInit" | "setTimeout" | "clearTimeout">;
const realSdk = () => ({ init: vi.fn(), login: vi.fn() });
function bootstrap() {
  const calls: unknown[] = [];
  const stub = { __buffer: { calls }, init: vi.fn(), login: vi.fn((...args: unknown[]) => { calls.push(args); }) };
  return stub;
}
beforeEach(() => {
  vi.resetModules(); vi.useFakeTimers(); scripts = [];
  browser = { setTimeout: (fn, ms) => Number(setTimeout(fn, ms)), clearTimeout: id => clearTimeout(id) };
  vi.stubGlobal("window", browser);
  vi.stubGlobal("document", { createElement: () => ({ src: "", async: false, onload: null, onerror: null, remove: vi.fn() }),
    head: { appendChild: (script: Script) => { scripts.push(script); } } });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it("does not resolve bootstrap onload and returns the real SDK from fbAsyncInit", async () => {
  const { loadMetaSignupSdk } = await import("./metaEmbeddedSignup");
  let settled = false;
  const ready = loadMetaSignupSdk("app").then(sdk => { settled = true; return sdk; });
  const stub = bootstrap(); browser.FB = stub;
  scripts[0].onload?.(); await Promise.resolve();
  expect(settled).toBe(false); expect(stub.init).not.toHaveBeenCalled();
  const actual = realSdk(); browser.FB = actual; browser.fbAsyncInit?.();
  await expect(ready).resolves.toBe(actual);
  expect(actual.init).toHaveBeenCalledWith({ appId: "app", version: "v25.0" });
  expect(vi.getTimerCount()).toBe(0);
});

it("a prepared launcher cannot retain the stale bootstrap reference after global replacement", async () => {
  const { loadMetaSignupSdk, launchMetaEmbeddedSignup } = await import("./metaEmbeddedSignup");
  const ready = loadMetaSignupSdk("app");
  const stub = bootstrap(); browser.FB = stub; scripts[0].onload?.();
  const actual = realSdk(); browser.FB = actual; browser.fbAsyncInit?.();
  const prepared = await ready;
  const controller = new AbortController();
  const events = new EventTarget();
  const result = launchMetaEmbeddedSignup(prepared, "config", controller.signal, {
    addEventListener: events.addEventListener.bind(events), removeEventListener: events.removeEventListener.bind(events),
    setTimeout: browser.setTimeout, clearTimeout: browser.clearTimeout,
  });
  const rejected = expect(result).rejects.toMatchObject({ name: "AbortError" });
  expect(prepared).not.toBe(stub);
  expect(actual.login).toHaveBeenCalledOnce(); expect(stub.__buffer.calls).toHaveLength(0);
  controller.abort(); await rejected;
});

it("coalesces simultaneous preparation and initializes the same ready SDK/app only once", async () => {
  const { loadMetaSignupSdk } = await import("./metaEmbeddedSignup");
  const first = loadMetaSignupSdk("app"), second = loadMetaSignupSdk("app");
  expect(scripts).toHaveLength(1);
  const actual = realSdk(); browser.FB = actual; browser.fbAsyncInit?.();
  expect(await first).toBe(actual); expect(await second).toBe(actual);
  expect(await loadMetaSignupSdk("app")).toBe(actual);
  expect(actual.init).toHaveBeenCalledOnce();
});

it("supports an already-real SDK without loading or awaiting another script", async () => {
  const { loadMetaSignupSdk } = await import("./metaEmbeddedSignup");
  const actual = realSdk(); browser.FB = actual;
  await expect(loadMetaSignupSdk("app")).resolves.toBe(actual);
  expect(scripts).toHaveLength(0); expect(actual.init).toHaveBeenCalledOnce();
});

it("times out a bootstrap whose real bundle never loads and allows a fresh retry", async () => {
  const { loadMetaSignupSdk } = await import("./metaEmbeddedSignup");
  const ready = loadMetaSignupSdk("app");
  const rejected = expect(ready).rejects.toThrow("could not load");
  browser.FB = bootstrap(); scripts[0].onload?.();
  await vi.advanceTimersByTimeAsync(15_000); await rejected;
  expect(browser.FB).toBeUndefined(); expect(scripts[0].remove).toHaveBeenCalledOnce();
  const retry = loadMetaSignupSdk("app");
  expect(scripts).toHaveLength(2);
  const actual = realSdk(); browser.FB = actual; browser.fbAsyncInit?.();
  await expect(retry).resolves.toBe(actual);
});

it("a script failure cleans the ready callback and retries without launching anything", async () => {
  const { loadMetaSignupSdk } = await import("./metaEmbeddedSignup");
  const ready = loadMetaSignupSdk("app"); const rejected = expect(ready).rejects.toThrow("could not load");
  scripts[0].onerror?.(); await rejected;
  expect(browser.fbAsyncInit).toBeUndefined(); expect(vi.getTimerCount()).toBe(0);
  const retry = loadMetaSignupSdk("app");
  const actual = realSdk(); browser.FB = actual; scripts[1].onload?.();
  await expect(retry).resolves.toBe(actual); expect(actual.login).not.toHaveBeenCalled();
});

it("preserves an existing ready callback without replacing another later owner", async () => {
  const { loadMetaSignupSdk } = await import("./metaEmbeddedSignup");
  const previous = vi.fn(); browser.fbAsyncInit = previous;
  const ready = loadMetaSignupSdk("app");
  const actual = realSdk(); browser.FB = actual; browser.fbAsyncInit?.();
  await ready; expect(previous).toHaveBeenCalledOnce(); expect(browser.fbAsyncInit).toBe(previous);
});

it("refuses conflicting app initialization on the same SDK until a reload", async () => {
  const { loadMetaSignupSdk } = await import("./metaEmbeddedSignup");
  const actual = realSdk(); browser.FB = actual;
  await loadMetaSignupSdk("first-app");
  await expect(loadMetaSignupSdk("changed-app")).rejects.toThrow("configuration changed");
  expect(actual.init).toHaveBeenCalledOnce();
});
