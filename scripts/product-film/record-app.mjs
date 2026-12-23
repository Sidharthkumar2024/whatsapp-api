// Records the real app, signed in, on a throwaway sample shop, and writes the
// pictures, camera moves and captions that compose.swift turns into the film.
//
//   1. TOUR_DATABASE_URL=… node seed-sample.mjs        (fresh sample shop)
//   2. TOUR_PASSWORD=… node record-app.mjs <folder>    (this file)
//   3. swift compose.swift <folder>/timeline.json <film>.mp4
//
// FILM_SITE is the website; FILM_API is an API started on the sample database.
// Everything outside this computer is blocked, so no message can leave it.
import { createRequire } from "node:module";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
const { chromium } = createRequire(new URL("../../apps/web/package.json", import.meta.url))("@playwright/test");
const out = process.argv[2];
const site = process.env.FILM_SITE ?? "http://localhost:3300";
const [builtApi, sampleApi] = [process.env.FILM_BUILT_API ?? "http://localhost:3301", process.env.FILM_API ?? "http://localhost:3302"];
const local = (url) => ["localhost", "127.0.0.1"].includes(new URL(url).hostname);
if (![site, builtApi, sampleApi].every(local)) throw new Error("The film is only recorded from this computer.");
if (!out || !process.env.TOUR_PASSWORD) throw new Error("Give an output folder and TOUR_PASSWORD.");
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const W = 1280, H = 720;
// The scale is set on the browser itself, because the recording ignores a scale set on the page.
const browser = await chromium.launch({ channel: "chromium", args: ["--force-device-scale-factor=2", `--window-size=${W},${H + 87}`] });
const context = await browser.newContext({ viewport: null, locale: "en-IN", timezoneId: "Asia/Kolkata" });
await context.route((url) => /^http/.test(url.protocol) && !local(url.href), (route) => route.abort());
await context.route(`${builtApi}/**`, (route) => route.continue({ url: route.request().url().replace(builtApi, sampleApi) }));
await context.routeWebSocket(new RegExp(new URL(builtApi).host), (socket) => socket.connectToServer({ url: socket.url().replace(new URL(builtApi).host, new URL(sampleApi).host) }));
context.setDefaultTimeout(8000);
const page = await context.newPage();
const size = await page.evaluate(() => [innerWidth, innerHeight, devicePixelRatio]);
if (String(size) !== String([W, H, 2])) throw new Error(`Unexpected window size: ${size}`);

// ---- Clock: waiting for a page to load is cut out of the film. ----
const wall = () => Date.now() / 1000;
const cuts = [];
let began = 0, removed = 0, cutting = 0;
const now = () => (cutting || wall()) - began - removed;
const film = { shots: [], captions: [], camera: [], cursor: [], clicks: [] };
const chapters = [];
const raw = [];
const wait = (seconds) => page.waitForTimeout(seconds * 1000);
async function cut(work) {
  cutting = wall();
  await work();
  await wait(0.35);
  const end = wall();
  cuts.push([cutting, end]);
  removed += end - cutting;
  cutting = 0;
}
const filmTime = (time) => {
  let gone = 0;
  for (const [from, to] of cuts) { if (time >= to) gone += to - from; else if (time > from) return { time: from - began - gone, hidden: true }; }
  return { time: time - began - gone, hidden: false };
};

// ---- Actor: a visible pointer that moves, clicks and types like a person. ----
let pointer = { x: W * 0.62, y: H * 0.6 };
async function moveTo(x, y) {
  const from = { ...pointer }, start = wall();
  const time = Math.min(0.75, 0.3 + Math.hypot(x - from.x, y - from.y) / 1800);
  for (;;) {
    const part = Math.min(1, (wall() - start) / time), eased = part * part * (3 - 2 * part);
    pointer = { x: from.x + (x - from.x) * eased, y: from.y + (y - from.y) * eased };
    film.cursor.push({ t: now(), ...pointer });
    await page.mouse.move(pointer.x, pointer.y);
    if (part === 1) return;
    await page.waitForTimeout(12);
  }
}
async function point(target, place = 0.5) {
  await target.waitFor({ state: "visible" });
  await target.scrollIntoViewIfNeeded();
  const box = await target.boundingBox();
  await moveTo(box.x + Math.min(box.width * place, 260), box.y + box.height / 2);
}
async function click(target, place) {
  await point(target, place);
  await wait(0.12);
  film.clicks.push(now());
  await page.mouse.down(); await page.waitForTimeout(60); await page.mouse.up();
}
async function type(target, text, pace = 34) {
  await click(target);
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type(text, { delay: pace });
}
async function wheel(distance, seconds = 1) {
  const steps = Math.round(seconds * 40);
  for (let step = 0; step < steps; step += 1) { await page.mouse.wheel(0, distance / steps); await page.waitForTimeout(18); }
}
const camera = (zoom = 1, x = 0.5, y = 0.5) => film.camera.push({ t: now(), zoom, x, y });
async function lookAt(target, zoom = 1.5) {
  const box = await target.boundingBox();
  camera(zoom, (box.x + box.width / 2) / W, (box.y + box.height / 2) / H);
}
const says = [];
const say = (text) => says.push({ t: now(), chapter: chapters.at(-1).name, text });
const chapter = (name) => { chapters.push({ at: now(), name }); };
const menu = async (group, name) => {
  const side = page.locator("aside[data-portal-sidebar]:visible");
  const section = side.getByRole("button", { name: group, exact: true });
  if (await section.getAttribute("aria-expanded") === "false") { await click(section); await wait(0.35); }
  await click(side.getByRole("link", { name, exact: true }));
};
const button = (name, root = page) => root.getByRole("button", { name, exact: typeof name === "string" }).first();
const settle = () => page.waitForLoadState("networkidle", { timeout: 6000 }).catch(() => undefined);

// Warm every page first so the recording does not wait for a cold start.
await page.goto(`${site}/login`); await settle();
await page.evaluate(() => { localStorage.setItem("nx-theme", "light"); });
const cdp = await context.newCDPSession(page);
let count = 0;
cdp.on("Page.screencastFrame", ({ data, metadata, sessionId }) => {
  const file = `${String(count++).padStart(5, "0")}.jpg`;
  writeFileSync(`${out}/${file}`, Buffer.from(data, "base64"));
  raw.push({ time: metadata.timestamp, file });
  void cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => undefined);
});
began = wall();
await cdp.send("Page.startScreencast", { format: "jpeg", quality: 92, maxWidth: W * 2, maxHeight: H * 2, everyNthFrame: 1 });

const failed = [];
async function scene(name, work) {
  try { await work(); } catch (error) {
    failed.push(name);
    console.log(`SCENE ${name}: ${String(error.message).replace(/\x1b\[[0-9;]*m/g, "").slice(0, 700)}`);
    await page.screenshot({ path: `${out}/problem-${name}.png` }).catch(() => undefined);
  }
}
const only = process.env.FILM_ONLY?.split(",");
const wanted = (name) => !only || only.includes(name);

chapter("Welcome"); say("The real product, signed in. Every screen here is live, on a sample shop.");
await wait(3.4);

chapter("Sign in"); say("Sign in with your email. Your team uses the same workspace.");
await type(page.locator("input[type=email]"), "riya@urbanloom.example", 26);
await type(page.locator("input[type=password]"), process.env.TOUR_PASSWORD, 26);
await click(page.locator("button[type=submit]"));
await wait(0.4);
await cut(async () => { await page.waitForURL((url) => !/login/.test(url.pathname), { timeout: 30000 }); await settle(); await page.getByText("Keep default").click({ timeout: 2500 }).catch(() => undefined); await settle(); });
say("Home shows what to do next: drafts, your number, credits and shortcuts.");
await wait(1.2); await moveTo(560, 480); await wheel(520, 1.6); await wait(1.2); await wheel(-520, 0.8); await wait(0.3);

if (wanted("inbox")) await scene("inbox", async () => {
  chapter("Team inbox"); say("Website, WhatsApp, Instagram and Facebook chats arrive in one list.");
  await menu("Conversations", "Inbox"); await cut(settle);
  await wait(1.4);
  await click(page.getByText("Aarav Sharma").first()); await wait(1.2);
  camera(1.45, 0.75, 0.9); say("Read the chat and reply. The customer sees it where they wrote.");
  const box = page.getByPlaceholder("Type a message");
  await type(box, "It takes 2 to 3 days to Pune, and delivery is free.");
  await wait(0.5); await page.keyboard.press("Enter"); await wait(1.8);
  camera(); await wait(0.6);
  say("Open the customer to assign the chat, plan a follow-up or create a deal.");
  await click(page.getByText("Sneha Das").first()); await wait(0.9);
  await click(button("Contact details")); await wait(0.6);
  camera(1.35, 0.95, 0.4); await wait(2.4); camera();
  await click(page.getByRole("complementary", { name: "Contact details" }).getByRole("button", { name: /close/i }).first()); await wait(0.5);
});

if (wanted("contacts")) await scene("contacts", async () => {
  chapter("Contacts"); say("Every customer in one list, with tags, source and consent.");
  await menu("Audience & CRM", "Contacts"); await cut(settle);
  await wait(1.2); await moveTo(700, 480); await wheel(420, 1.4); await wait(1.2); await wheel(-420, 0.7); await wait(0.4);
});

if (wanted("chatbot")) await scene("chatbot", async () => {
  chapter("Chatbot"); say("Start from a ready chatbot. There are 162, sorted by business.");
  await menu("AI & Automation", "Chatbots & flows"); await cut(settle); await wait(0.8);
  await click(button("Templates")); await wait(0.7);
  await type(page.getByLabel("Search templates"), "clothing", 60); await wait(0.7);
  await click(button(/Preview template: Catalog and quote/)); await wait(0.6);
  camera(1.3, 0.95, 0.5); say("Read the sample chat before you use it."); await wait(2.2);
  camera(); await click(button("Use this template"));
  await cut(async () => { await page.waitForURL(/flows\/.*edit/); await settle(); await page.locator(".react-flow__node").first().waitFor(); await wait(0.8); });
  say("This is the builder. Each box is a step, and each line is where the chat goes next.");
  await wait(0.6); camera(1.6, 0.42, 0.42); await wait(3.4);
  await click(page.locator(".react-flow__node", { hasText: "Send reply buttons" })); await wait(0.5);
  camera(1.5, 0.98, 0.6); say("Click a step to change what the bot says. The preview updates as you type.");
  const words = page.getByLabel("Body text");
  await type(words, "Hi! Welcome to Urban Loom. Browse the hoodies or ask for a quote?", 30); await wait(1.6);
  camera(); say("Add a step: send a picture, ask a question, book a visit or take a payment."); await wait(0.5);
  await click(button("Add step")); await wait(0.5);
  camera(1.35, 0.02, 0.35);
  await type(page.getByLabel("Search bot actions"), "payment", 70); await wait(1.4);
  await page.keyboard.press("ControlOrMeta+a"); await page.keyboard.press("Backspace"); await wait(0.5);
  await moveTo(110, 520); await wheel(700, 1.8); await wait(0.4);
  camera(); say("Test it as a customer. Nothing is sent.");
  await click(button("Test chatbot")); await wait(0.5);
  const test = page.locator("dialog[open]");
  camera(1.45, 0.5, 0.45);
  await type(test.getByLabel("Sample incoming message"), "catalog", 60);
  await click(button("Start", test)); await wait(1.7);
  await click(button("Get a quote", test)); await wait(1.5);
  await type(test.getByPlaceholder("Reply as the customer"), "60 olive hoodies for our college fest", 32);
  await click(button("Send test reply", test)); await wait(2.2);
  camera(); await click(button("Close", test)); await wait(0.4);
  say("Save the draft, then publish. Older versions stay available.");
  if (await button("Save draft").isEnabled()) { await click(button("Save draft")); await wait(1.2); }
  await click(button("Publish")); await wait(0.6); camera(1.4, 0.5, 0.5);
  await type(page.locator("dialog[open] textarea"), "New welcome message", 34); await wait(1);
  await click(button("Cancel", page.locator("dialog[open]"))); camera(); await wait(0.4);
});

if (wanted("ai")) await scene("ai", async () => {
  chapter("AI agent"); say("Give the AI your own documents, then ask it a question.");
  await cut(async () => { await page.goto(`${site}/knowledge-base`); await settle(); });
  await wait(0.6); await click(page.getByText("Other sources").first()); await wait(0.6);
  camera(1.35, 0.6, 0.6);
  await type(page.getByPlaceholder("What are your opening hours?"), "Can I exchange a hoodie?", 40);
  await click(page.getByRole("button", { name: "Search", exact: true }).first()); await wait(2.4); camera();
  say("Set how the agent speaks, and when it passes the chat to a person.");
  await menu("AI & Automation", "AI Agents"); await cut(settle); await wait(0.8);
  await click(button("Edit bot")); await wait(2.6);
  await click(button("Cancel", page.locator("dialog[open]"))); await wait(0.3);
});

if (wanted("campaigns")) await scene("campaigns", async () => {
  chapter("Campaigns"); say("Send one offer to many customers. Pick who gets it.");
  await menu("Marketing", "Campaigns"); await cut(settle); await wait(1.3);
  await cut(async () => { await page.goto(`${site}/broadcast/create`); await settle(); });
  await type(page.getByLabel("Campaign name"), "New Year hoodie offer", 36);
  await click(button("Continue to audience")); await wait(0.5);
  await click(page.getByText("All contacts", { exact: true }).first()); await wait(0.9);
  camera(1.25, 0.6, 1); say("People who did not agree to messages are left out for you."); await wait(2.2); camera();
  await click(button("Continue to message")); await wait(0.5);
  await click(page.getByText("Pick an approved template").first()); await wait(0.7);
  await click(page.locator("dialog[open]").getByText("winter_offer").first()); await wait(0.9);
  say("Choose an approved template and see it as the customer will.");
  await wait(1.2);
  await type(page.getByLabel("Text for {{1}}"), "there", 50);
  await type(page.getByLabel("Text for {{2}}"), "15%", 60);
  camera(1.4, 0.98, 0.45); await wait(2.4); camera(); await wait(0.3);
  say("Afterwards, see how many people received and read it.");
  await cut(async () => { await page.goto(`${site}/campaigns`); await settle(); });
  await click(page.getByRole("link", { name: /report|Winter/i }).first()); await cut(async () => { await page.waitForURL(/report/); await settle(); });
  await wait(0.5); camera(1.3, 0.6, 0.45); await wait(2.6); camera(); await wait(0.3);
});

if (wanted("orders")) await scene("orders", async () => {
  chapter("Orders"); say("Orders from chat appear here. Open one to see the items and total.");
  await menu("Commerce & Growth", "Commerce"); await cut(settle); await wait(0.5);
  await cut(async () => { await page.goto(`${site}/commerce/orders`); await settle(); });
  await wait(0.8); await click(button(/^View/)); await wait(3); await page.keyboard.press("Escape"); await wait(0.4);
});

if (wanted("bookings")) await scene("bookings", async () => {
  chapter("Bookings"); say("Customers book a free time. See the week by person.");
  await menu("Audience & CRM", "Appointments"); await cut(settle); await wait(0.9);
  await click(page.getByRole("button", { name: "Week" }).or(page.getByRole("tab", { name: "Week" })).first()); await wait(0.9);
  camera(1.25, 0.6, 0.7); await wait(2.6); camera(); await wait(0.3);
});

if (wanted("sales")) await scene("sales", async () => {
  chapter("Sales pipeline"); say("Track every deal from first message to paid.");
  await menu("Audience & CRM", "Sales pipeline"); await cut(settle); await wait(1.6);
  await click(page.getByText("College fest hoodies, 60 pieces").first()); await wait(2.4); await page.keyboard.press("Escape"); await wait(0.4);
});

if (wanted("reports")) await scene("reports", async () => {
  chapter("Reports"); say("See messages, reply time and the work of each person.");
  await menu("Overview", "Analytics & Reports"); await cut(settle); await wait(0.9);
  await moveTo(720, 470); await wheel(560, 1.6); await wait(1.8);
  await cut(async () => { await page.goto(`${site}/reports/agents`); await settle(); }); await wait(2);
});

chapter("Start"); say("Start free at nexadly. Connect your number when you are ready.");
await wait(3.2);
const length = now();
await cdp.send("Page.stopScreencast"); await wait(0.3);

// Keep the last picture taken inside each cut: it is the loaded page.
raw.sort((a, b) => a.time - b.time);
for (const [index, shot] of raw.entries()) {
  const place = filmTime(shot.time), next = raw[index + 1] && filmTime(raw[index + 1].time);
  if (place.hidden && next?.hidden && next.time === place.time) continue;
  film.shots.push({ t: Math.max(0, place.time), file: shot.file });
}

// ---- Captions, title and closing card as see-through pictures. ----
const plainBrowser = await chromium.launch();
const plain = await plainBrowser.newPage({ viewport: { width: 1920, height: 1080 } });
await plain.goto(`${site}/login`);
const logo = `${site}/brand/nexadly-mark.png`;
const card = (title, text) => `<div style="position:absolute;inset:0;background:#082a1f;display:grid;place-content:center;justify-items:center;text-align:center;gap:26px"><img src="${logo}" width="130"><h1 style="margin:0;font-size:92px;letter-spacing:-3px">${title}</h1><p style="margin:0;font-size:36px;color:#b9d8c9">${text}</p></div>`;
for (const [index, item] of says.entries()) {
  const body = item.chapter === "Welcome" ? card("Inside Nexadly", "The real product, signed in, on a sample shop")
    : item.chapter === "Start" ? card("Try it yourself", "Start free. Connect your number when you are ready.")
    : `<div style="position:absolute;left:128px;right:128px;bottom:0;height:116px;display:flex;align-items:center;gap:26px;font-size:33px"><b style="flex:none;border-radius:99px;background:#86efac;color:#06281b;padding:9px 22px;font-size:25px">${item.chapter.replace("&", "&amp;")}</b><span style="font-weight:600">${item.text}</span><small style="margin-left:auto;flex:none;font-size:20px;color:#8fb5a3">Sample shop</small></div>`;
  await plain.setContent(`<body style="margin:0;color:#fff;font-family:Inter,-apple-system,Helvetica,sans-serif;background:transparent">${body}</body>`);
  await plain.evaluate(() => Promise.all([...document.images].map((image) => image.decode())));
  const file = `caption-${String(index).padStart(2, "0")}.png`;
  await plain.screenshot({ path: `${out}/${file}`, omitBackground: true });
  film.captions.push({ t: item.t, file });
}
writeFileSync(`${out}/timeline.json`, JSON.stringify({ length, ...film }));
writeFileSync(`${out}/chapters.json`, JSON.stringify({ length, chapters, says }, null, 1));
const stamp = (time) => new Date(time * 1000).toISOString().slice(11, 23);
writeFileSync(`${out}/captions.vtt`, `WEBVTT\n\n${says.map((item, index) => `${stamp(item.t)} --> ${stamp(says[index + 1]?.t ?? length)}\n${item.text}\n`).join("\n")}`);
console.log(`${length.toFixed(1)} seconds, ${film.shots.length} of ${raw.length} pictures${failed.length ? `, problems in: ${failed.join(", ")}` : ""}`);
console.log(chapters.map((item) => `${item.at.toFixed(1)} ${item.name}`).join(" | "));
await Promise.all([browser.close(), plainBrowser.close()]);
process.exitCode = failed.length ? 1 : 0;
