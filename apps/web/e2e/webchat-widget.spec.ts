import { expect, test, type Page } from "@playwright/test";
import { buildWebchatWidgetJs, type WebchatWidgetOptions } from "../../api/src/services/webchatWidget.service";
import { introduceVisitor } from "./helpers";

async function widgetFixture(page: Page, baseURL: string, options: WebchatWidgetOptions = {}, blockedStorage = false, preview = false, flags: { holdAck?: boolean; failAck?: boolean; choices?: boolean } = {}) {
  const origin = new URL(baseURL).origin;
  const posts: Array<{ sessionId: string; text: string }> = [];
  let polls = 0;
  let releaseAck = () => {};
  const ack = flags.holdAck ? new Promise<void>(resolve => { releaseAck = resolve; }) : Promise.resolve();
  await page.addInitScript(({ blockedStorage }) => {
    const streams: { closed: boolean }[] = [];
    Object.defineProperty(window, "webchatStreams", { value: streams });
    Object.defineProperty(window, "EventSource", { value: class {
      state = { closed: false };
      constructor() { streams.push(this.state); }
      close() { this.state.closed = true; }
    } });
    if (blockedStorage) {
      Storage.prototype.getItem = () => { throw new DOMException("Storage denied", "SecurityError"); };
      Storage.prototype.setItem = () => { throw new DOMException("Storage denied", "SecurityError"); };
    }
  }, { blockedStorage });
  await page.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.pathname === "/widget-audit") return route.fulfill({ contentType: "text/html; charset=utf-8", body: `<!doctype html><html style="color-scheme:dark"><head><meta charset="utf-8"></head><body><script src="${origin}/api/v1/public/webchat/fixture/widget.js" ${preview ? "data-nx-webchat-preview" : ""}></script></body></html>` });
    if (url.pathname.endsWith("/widget.js")) return route.fulfill({ contentType: "application/javascript", body: buildWebchatWidgetJs("fixture", { title: "Website support", ...options }) });
    if (url.pathname.endsWith("/message")) {
      // The visitor's introduction always succeeds and is not a chat message.
      if (String(request.postDataJSON().text).startsWith("Live chat enquiry")) return route.fulfill({ status: 201, json: { success: true, data: { messageId: "introduction" } } });
      posts.push(request.postDataJSON());
      const messageId = `visitor-confirmed-${posts.length}`;
      await ack;
      return route.fulfill({ status: flags.failAck ? 503 : 201, json: { success: !flags.failAck, data: { messageId } } });
    }
    if (url.pathname.endsWith("/messages")) {
      polls += 1;
      return route.fulfill({ json: { success: true, data: [
        ...(flags.choices ? [{ id: "choice-prompt", from: "business", text: "Choose a topic", at: "2026-12-04T11:59:00Z", payload: { type: "quick_replies", choices: [{ id: "pricing-choice", title: "Pricing" }] } }] : []),
        ...posts.map((post, index) => ({ id: `visitor-confirmed-${index + 1}`, from: "visitor", text: post.text, at: `2026-12-04T12:00:0${index}Z` })),
        ...(posts.length ? [{ id: "business-reply", from: "business", text: "We can help", at: "2026-12-04T12:00:10Z" }] : []),
      ] } });
    }
    return route.abort();
  });
  await page.goto("/widget-audit");
  return { posts, polls: () => polls, releaseAck };
}

test("native widget survives blocked storage, keeps one session and closes live work with Escape", async ({ page, baseURL }) => {
  const fixture = await widgetFixture(page, baseURL!, {}, true);
  const launcher = page.getByRole("button", { name: "Website support", exact: true });
  await launcher.click();
  await expect(launcher).toHaveAttribute("aria-expanded", "true");
  await introduceVisitor(page);
  const input = page.getByRole("textbox", { name: "Message", exact: true });
  await expect(input).toBeFocused();
  await expect(input).toHaveAttribute("maxlength", "4096");
  await input.fill("A visitor question");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect.poll(() => fixture.posts.length).toBe(1);
  expect(fixture.posts[0].sessionId.length).toBeGreaterThanOrEqual(6);
  await input.press("Escape");
  await expect(launcher).toHaveAttribute("aria-expanded", "false");
  await expect(launcher).toBeFocused();
  expect(await page.evaluate(() => (window as Window & { webchatStreams: { closed: boolean }[] }).webchatStreams)).toEqual([{ closed: true }]);
  await launcher.click();
  await expect(page.getByText("We can help", { exact: true })).toBeVisible();
  await expect(page.getByText("A visitor question", { exact: true })).toHaveCount(1);
  await input.fill("Second question");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect.poll(() => fixture.posts.length).toBe(2);
  expect(fixture.posts[1].sessionId).toBe(fixture.posts[0].sessionId);
  await page.getByRole("button", { name: "Close chat", exact: true }).click();
  expect(await page.evaluate(() => (window as Window & { webchatStreams: { closed: boolean }[] }).webchatStreams.every(stream => stream.closed))).toBe(true);
});

for (const [color, foreground] of [["#ffffff", "rgb(0, 0, 0)"], ["#000000", "rgb(255, 255, 255)"]] as const) {
  test(`native widget remains readable with ${color} on a dark host and honors left placement`, async ({ page, baseURL }) => {
    await widgetFixture(page, baseURL!, { color, position: "left" });
    const launcher = page.getByRole("button", { name: "Website support", exact: true });
    expect(await launcher.evaluate(element => getComputedStyle(element).left)).toBe("20px");
    await launcher.click();
    await introduceVisitor(page);
    expect(await page.getByRole("button", { name: "Send", exact: true }).evaluate(element => getComputedStyle(element).color)).toBe(foreground);
    expect(await page.getByRole("textbox", { name: "Message", exact: true }).evaluate(element => ({ color: getComputedStyle(element).color, background: getComputedStyle(element).backgroundColor, scheme: getComputedStyle(element).colorScheme }))).toEqual({ color: "rgb(15, 23, 42)", background: "rgb(255, 255, 255)", scheme: "light" });
    await page.getByRole("button", { name: "Close chat", exact: true }).click();
  });
}

test("native preview stays read-only without storage, polling or live streams", async ({ page, baseURL }) => {
  const fixture = await widgetFixture(page, baseURL!, {}, true, true);
  await page.getByRole("button", { name: "Website support", exact: true }).click();
  await introduceVisitor(page);
  await expect(page.getByRole("textbox", { name: "Message", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Send", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Close chat", exact: true })).toBeFocused();
  expect(fixture.posts).toEqual([]);
  expect(fixture.polls()).toBe(0);
  expect(await page.evaluate(() => (window as Window & { webchatStreams: unknown[] }).webchatStreams.length)).toBe(0);
});

for (const failAck of [false, true]) {
  test(`native text send reconciles poll-before-ack ${failAck ? "without resending an unknown outcome" : "with exactly one confirmed echo"}`, async ({ page, baseURL }) => {
    const fixture = await widgetFixture(page, baseURL!, {}, false, false, { holdAck: true, failAck });
    const launcher = page.getByRole("button", { name: "Website support", exact: true });
    await launcher.click();
    await introduceVisitor(page);
    const input = page.getByRole("textbox", { name: "Message", exact: true });
    await input.fill("A delayed message");
    await page.getByRole("button", { name: "Send", exact: true }).click();
    await expect.poll(() => fixture.posts.length).toBe(1);
    await expect(page.getByText("Sending message…", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Close chat", exact: true }).click();
    await launcher.click();
    await expect(page.getByText("A delayed message", { exact: true })).toHaveCount(1);
    await expect(page.getByText("We can help", { exact: true })).toBeVisible();
    if (failAck) await input.fill("A newer unsent draft");
    fixture.releaseAck();
    await expect(page.locator("[data-nx-webchat-pending]")).toHaveCount(0);
    await expect(page.getByText("A delayed message", { exact: true })).toHaveCount(1);
    if (failAck) {
      await expect(page.getByRole("alert")).toContainText("check the chat before trying again");
      await expect(input).toHaveValue("A newer unsent draft");
    } else await expect(page.getByRole("alert")).toHaveCount(0);
    expect(fixture.posts).toHaveLength(1);
  });
}

for (const failAck of [false, true]) test(`native quick choice reconciles persisted inbound before its ${failAck ? "unknown" : "delayed"} acknowledgement`, async ({ page, baseURL }) => {
  const fixture = await widgetFixture(page, baseURL!, {}, false, false, { holdAck: true, failAck, choices: true });
  const launcher = page.getByRole("button", { name: "Website support", exact: true });
  await launcher.click();
  await introduceVisitor(page);
  await page.getByRole("button", { name: "Pricing", exact: true }).click();
  await expect.poll(() => fixture.posts.length).toBe(1);
  await page.getByRole("button", { name: "Close chat", exact: true }).click();
  await launcher.click();
  await expect(page.getByText("We can help", { exact: true })).toBeVisible();
  await expect(page.getByText("Pricing", { exact: true })).toHaveCount(2); // choice + one persisted visitor row
  fixture.releaseAck();
  await expect(page.locator("[data-nx-webchat-pending]")).toHaveCount(0);
  await expect(page.getByText("Pricing", { exact: true })).toHaveCount(2);
  if (failAck) {
    await expect(page.getByRole("alert")).toContainText("check the chat before trying again");
    await expect(page.getByRole("button", { name: "Pricing", exact: true })).toBeDisabled();
  }
  expect(fixture.posts).toHaveLength(1);
});
