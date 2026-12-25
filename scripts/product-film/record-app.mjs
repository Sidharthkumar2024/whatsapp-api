// Records the real app, signed in, on a throwaway sample shop, and writes the
// pictures, camera moves and captions that compose.swift turns into the film.
//
//   1. TOUR_DATABASE_URL=… node seed-sample.mjs        (fresh sample shop)
//   2. TOUR_PASSWORD=… node record-app.mjs <folder>    (this file)
//   3. swift compose.swift <folder>/timeline.json <film>.mp4
//
// FILM_SITE is the website; FILM_API is an API started on the sample database.
// Everything outside this computer is blocked, so no message can leave it.
//
// Narration: each say("…") line is spoken from <NARRATION>/<name>.wav. Put a
// licensed recording there (lines.json lists the names and words). A missing
// line is made with the Mac voice in DRAFT_VOICE. Apple does not allow its
// voices in business videos, so a draft like that must never be published.
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
const { chromium } = createRequire(new URL("../../apps/web/package.json", import.meta.url))("@playwright/test");
const out = process.argv[2];
const site = process.env.FILM_SITE ?? "http://localhost:3300";
const [builtApi, sampleApi] = [process.env.FILM_BUILT_API ?? "http://localhost:3301", process.env.FILM_API ?? "http://localhost:3302"];
const local = (url) => ["localhost", "127.0.0.1"].includes(new URL(url).hostname);
if (![site, builtApi, sampleApi].every(local)) throw new Error("The film is only recorded from this computer.");
if (!out || !process.env.TOUR_PASSWORD) throw new Error("Give an output folder and TOUR_PASSWORD.");
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

// ---- Voice: every line is ready, with its length, before the recording starts. ----
const voices = process.env.NARRATION ?? `${out}/voice`;
mkdirSync(voices, { recursive: true });
const voiceName = (text) => createHash("sha1").update(text).digest("hex").slice(0, 12);
const spoken = new Map();
for (const [, text] of readFileSync(fileURLToPath(import.meta.url), "utf8").matchAll(/await say\("([^"]+)"/g)) {
  const file = `${voices}/${voiceName(text)}.wav`;
  if (!existsSync(file)) {
    if (!process.env.DRAFT_VOICE) throw new Error(`No recording for: ${text}`);
    execFileSync("say", ["-v", process.env.DRAFT_VOICE, "-r", "172", "-o", `${file}.aiff`, text]);
    execFileSync("afconvert", ["-f", "WAVE", "-d", "LEI16@44100", "-c", "1", `${file}.aiff`, file]);
    rmSync(`${file}.aiff`);
  }
  spoken.set(text, { file, seconds: Number(/estimated duration: ([\d.]+)/.exec(execFileSync("afinfo", [file], { encoding: "utf8" }))[1]) });
}
writeFileSync(`${voices}/lines.json`, JSON.stringify([...spoken].map(([text, { file }]) => ({ file: file.split("/").at(-1), text })), null, 1));

const W = 1280, H = 720;
// The scale is set on the browser itself, because the recording ignores a scale set on the page.
const browser = await chromium.launch({ channel: "chromium", args: ["--force-device-scale-factor=2", `--window-size=${W},${H + 87}`] });
const context = await browser.newContext({ viewport: null, locale: "en-IN", timezoneId: "Asia/Kolkata" });
await context.route((url) => /^http/.test(url.protocol) && !local(url.href), (route) => route.abort());
await context.route(`${builtApi}/**`, (route) => route.continue({ url: route.request().url().replace(builtApi, sampleApi) }));
await context.routeWebSocket(new RegExp(new URL(builtApi).host), (socket) => socket.connectToServer({ url: socket.url().replace(new URL(builtApi).host, new URL(sampleApi).host) }));
// Meta sign-in is not set up on a sample shop. Show the button as customers see it; it opens nothing here.
await context.route("**/api/v1/whatsapp/embedded-signup/config", (route) => route.fulfill({ json: { success: true, data: { appId: "1", configId: "1", graphVersion: "v25.0" } }, headers: { "access-control-allow-origin": site, "access-control-allow-credentials": "true" } }));
await context.route("https://connect.facebook.net/**", (route) => route.fulfill({ contentType: "text/javascript", body: "window.FB={init(){},login(){}};window.fbAsyncInit&&window.fbAsyncInit();" }));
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
let quiet = 0, coming = "";
// Waits for the last line to finish, then starts the next one.
async function say(text, steps) {
  while (now() < quiet) await page.waitForTimeout(40);
  if (coming) { chapters.push({ at: now(), name: coming }); coming = ""; }
  says.push({ t: now(), chapter: chapters.at(-1).name, text, steps });
  quiet = now() + spoken.get(text).seconds + 0.35;
}
const spokenOut = async () => { while (now() < quiet) await page.waitForTimeout(40); };
const chapter = (name) => { coming = name; };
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

const open = async (path, now = false) => { if (!now) await spokenOut(); await cut(async () => { await page.goto(`${site}${path}`); await settle(); }); await wait(0.5); };
const look = async (distance = 420) => { await moveTo(720, 470); await wheel(distance, 1.4); await wait(0.8); await wheel(-distance, 0.8); };

chapter("Welcome"); await say("Welcome to Nexadly. We will create an account, connect WhatsApp, and see what each feature is for.");
await cut(async () => { await page.goto(`${site}/signup`); await settle(); }); await spokenOut();

if (wanted("account")) await scene("account", async () => {
  chapter("Create an account"); await say("Start with a free account. Type your name, your business, your work email and a password.");
  await type(page.locator("#signup-name"), "Riya Kapoor", 45);
  await type(page.locator("#signup-company"), "Urban Loom", 45);
  await type(page.locator("#signup-email"), "riya@urbanloom.example", 30);
  await type(page.locator("#signup-password"), "sample-password", 30);
  await point(button("Create account", page.locator("form")));
  await say("We email you a link. Open it once, and your account is ready."); await spokenOut();
});

chapter("Sign in"); await cut(async () => { await page.goto(`${site}/login`); await settle(); });
await say("Now sign in with the same email.");
await type(page.locator("input[type=email]"), "riya@urbanloom.example", 26);
await type(page.locator("input[type=password]"), process.env.TOUR_PASSWORD, 26);
await click(page.locator("button[type=submit]"));
await wait(0.4);
await cut(async () => { await page.waitForURL((url) => !/login/.test(url.pathname), { timeout: 30000 }); await settle(); await page.getByText("Keep default").click({ timeout: 2500 }).catch(() => undefined); await settle(); });
await say("Home is where the day starts. It shows what needs you, your plan, your credits and quick shortcuts.");
await wait(0.8); await look(520); await spokenOut();

if (wanted("meta")) await scene("meta", async () => {
  chapter("Connect WhatsApp"); await say("Next, connect your WhatsApp number with Meta, the company that runs WhatsApp. Open WhatsApp setup.");
  await menu("Account", "WhatsApp setup"); await cut(async () => { await settle(); await button("Connect now").waitFor(); }); await wait(0.5);
  await button("Connect now").scrollIntoViewIfNeeded(); await wait(0.4);
  await say("For a new number, press Connect now. If you use the WhatsApp Business app, you can keep it on your phone too.");
  await point(button("Connect now")); await wait(2.6); await point(button("Connect Business app number"));
  await say("A secure Meta window opens. Sign in to Facebook, choose your business, choose your number, and type the code Meta sends.", ["Sign in to Facebook", "Choose your business", "Choose your number", "Type Meta's code"]);
  await say("Nexadly then registers the number for you. There is no key or token to copy.", ["Number registered", "Messages reach your inbox", "No keys to copy"]);
  await say("You pay Meta directly for WhatsApp messages. Verify your business with Meta to reach more people each day.", ["Pay Meta directly", "Verify your business", "Reach more people"]);
  await spokenOut();
});

if (wanted("inbox")) await scene("inbox", async () => {
  chapter("Team inbox"); await say("The team inbox keeps WhatsApp, Instagram, Facebook and website chats in one list, so no customer is missed.");
  await menu("Conversations", "Inbox"); await cut(settle);
  await wait(1.2);
  await click(page.getByText("Aarav Sharma").first()); await wait(0.6);
  await say("Read the chat and reply. The customer sees it in the app they wrote from.");
  camera(1.45, 0.75, 0.9);
  await type(page.getByPlaceholder("Type a message"), "It takes 2 to 3 days to Pune, and delivery is free.");
  await wait(0.4); await page.keyboard.press("Enter"); await wait(1.4);
  camera(); await wait(0.4);
  await say("Open the customer to assign the chat, plan a follow-up or start a deal.");
  await click(page.getByText("Sneha Das").first()); await wait(0.7);
  await click(button("Contact details")); await wait(0.5);
  camera(1.35, 0.95, 0.4); await spokenOut(); camera();
  await click(page.getByRole("complementary", { name: "Contact details" }).getByRole("button", { name: /close/i }).first()); await wait(0.4);
});

if (wanted("contacts")) await scene("contacts", async () => {
  chapter("Contacts"); await say("Contacts is your customer book. Import a sheet, add tags, and see who agreed to receive messages.");
  await menu("Audience & CRM", "Contacts"); await cut(settle);
  await wait(0.8); await look(); await spokenOut();
  await open("/contact-groups");
  await say("Put customers in groups, such as VIP customers, and message only that group."); await wait(0.6); await moveTo(640, 300); await spokenOut();
});

if (wanted("templates")) await scene("templates", async () => {
  chapter("Templates"); await say("When you write to a customer first, WhatsApp needs an approved template. Write it here and send it to Meta for review.");
  await menu("Marketing", "Templates"); await cut(settle); await wait(0.8);
  await point(page.getByText("winter_offer").first()); await wait(1.5); await point(page.getByText("New template").first()); await spokenOut();
});

if (wanted("campaigns")) await scene("campaigns", async () => {
  chapter("Campaigns"); await say("Campaigns send one offer to many customers, now or at a time you choose.");
  await menu("Marketing", "Campaigns"); await cut(settle); await wait(1);
  await open("/broadcast/create");
  await type(page.getByLabel("Campaign name"), "New Year hoodie offer", 36);
  await click(button("Continue to audience")); await wait(0.5);
  await click(page.getByText("All contacts", { exact: true }).first()); await wait(0.6);
  await say("People who did not agree to messages are left out for you."); camera(1.25, 0.6, 1); await spokenOut(); camera();
  await click(button("Continue to message")); await wait(0.5);
  await click(page.getByText("Pick an approved template").first()); await wait(0.6);
  await click(page.locator("dialog[open]").getByText("winter_offer").first()); await wait(0.6);
  await say("Choose the template, fill in the words, and see it as the customer will.");
  await type(page.getByLabel("Text for {{1}}"), "there", 50);
  await type(page.getByLabel("Text for {{2}}"), "15%", 60);
  camera(1.4, 0.98, 0.45); await spokenOut(); camera(); await wait(0.3);
  await open("/campaigns");
  await click(page.getByRole("link", { name: /report|Winter/i }).first()); await cut(async () => { await page.waitForURL(/report/); await settle(); });
  await say("Later, the report shows how many people received it, read it and clicked."); await wait(0.4); camera(1.3, 0.6, 0.45); await spokenOut(); camera(); await wait(0.3);
});

if (wanted("chatbot")) await scene("chatbot", async () => {
  chapter("Chatbot"); await say("A chatbot answers common questions, day and night. Start from a ready one, sorted by business.");
  await menu("AI & Automation", "Chatbots & flows"); await cut(settle); await wait(0.6);
  await click(button("Templates")); await wait(0.6);
  await type(page.getByLabel("Search templates"), "clothing", 60); await wait(0.6);
  await click(button(/Preview template: Catalog and quote/)); await wait(0.5);
  camera(1.3, 0.95, 0.5); await spokenOut(); await wait(0.6);
  camera(); await click(button("Use this template"));
  await cut(async () => { await page.waitForURL(/flows\/.*edit/); await settle(); await page.locator(".react-flow__node").first().waitFor(); await wait(0.8); });
  await say("This is the builder. Each box is a step, and each line shows where the chat goes next.");
  camera(1.6, 0.42, 0.42); await spokenOut();
  await click(page.locator(".react-flow__node", { hasText: "Send reply buttons" })); await wait(0.4);
  await say("Click a step to change its words. The preview changes as you type."); camera(1.5, 0.98, 0.6);
  await type(page.getByLabel("Body text"), "Hi! Welcome to Urban Loom. Browse the hoodies or ask for a quote?", 30); await wait(0.8);
  camera(); await say("Add more steps: send a picture, ask a question, book a visit or take a payment.");
  await click(button("Add step")); await wait(0.5);
  camera(1.35, 0.02, 0.35);
  await type(page.getByLabel("Search bot actions"), "payment", 70); await wait(1);
  await page.keyboard.press("ControlOrMeta+a"); await page.keyboard.press("Backspace"); await wait(0.4);
  await moveTo(110, 520); await wheel(700, 1.8);
  camera(); await say("Test the chat as a customer before you publish. Nothing is sent.");
  await click(button("Test chatbot")); await wait(0.5);
  const test = page.locator("dialog[open]");
  camera(1.45, 0.5, 0.45);
  await type(test.getByLabel("Sample incoming message"), "catalog", 60);
  await click(button("Start", test)); await wait(1.4);
  await click(button("Get a quote", test)); await wait(1.2);
  await type(test.getByPlaceholder("Reply as the customer"), "60 olive hoodies for our college fest", 32);
  await click(button("Send test reply", test)); await wait(1.8);
  camera(); await click(button("Close", test)); await wait(0.4);
});

if (wanted("forms")) await scene("forms", async () => {
  chapter("WhatsApp forms"); await say("WhatsApp forms collect details without leaving the chat, such as a booking request, a quote or feedback.");
  await open("/whatsapp-forms", true); await wait(0.6);
  await click(page.getByRole("button", { name: /Form library/ }).or(page.getByRole("link", { name: /Form library/ })).first()); await cut(settle); await wait(1); await spokenOut();
});

if (wanted("ai")) await scene("ai", async () => {
  chapter("AI agent"); await say("The AI agent answers from your own documents. Add your prices, policies and timings, then ask a question to check.");
  await open("/knowledge-base", true);
  await click(page.getByText("Other sources").first()); await wait(0.5);
  camera(1.35, 0.6, 0.6);
  await type(page.getByPlaceholder("What are your opening hours?"), "Can I exchange a hoodie?", 40);
  await click(page.getByRole("button", { name: "Search", exact: true }).first()); await wait(1.6); await spokenOut(); camera();
  await say("Set how it speaks, and when it should hand the chat to a person.");
  await menu("AI & Automation", "AI Agents"); await cut(settle); await wait(0.5);
  await click(button("Edit bot")); await spokenOut(); await wait(0.6);
  await click(button("Cancel", page.locator("dialog[open]"))); await wait(0.3);
  await open("/dashboard");
  await say("Vani is your own assistant. Ask her, by voice or text, who to call today or how a campaign did.");
  await click(page.getByRole("button", { name: /Ask Vani/ }).first()); await wait(0.4); await click(page.getByRole("button", { name: "English", exact: true }).last()).catch(() => undefined); await wait(0.6); await spokenOut();
  await page.keyboard.press("Escape"); await wait(0.3);
});

if (wanted("receptionist")) await scene("receptionist", async () => {
  chapter("AI receptionist"); await say("The AI receptionist greets each customer, answers questions, books the visit, and asks for a review afterwards.");
  await open("/ai-receptionist", true); await look(360); await spokenOut();
});

if (wanted("instagram")) await scene("instagram", async () => {
  chapter("Comment to message"); await say("When someone comments a keyword on your Instagram post, they can get a private reply, and you get a new lead.");
  await menu("AI & Automation", "Comment to DM"); await cut(settle); await wait(0.8); await look(360); await spokenOut();
});

if (wanted("orders")) await scene("orders", async () => {
  chapter("Catalog and orders"); await say("Show your products in WhatsApp. Add them here, connect your Facebook catalog, and send them to Meta.");
  await menu("Commerce & Growth", "Commerce"); await cut(settle); await wait(0.6);
  await open("/commerce"); await look(320); await spokenOut();
  await open("/commerce/orders");
  await say("Orders from chat arrive here. Open one to see the items and the total, then update the customer.");
  await click(button(/^View/)); await spokenOut(); await page.keyboard.press("Escape"); await wait(0.4);
});

if (wanted("bookings")) await scene("bookings", async () => {
  chapter("Bookings"); await say("Customers choose a free time and book a visit. Your team sees the whole week.");
  await menu("Audience & CRM", "Appointments"); await cut(settle); await wait(0.7);
  await click(page.getByRole("button", { name: "Week" }).or(page.getByRole("tab", { name: "Week" })).first()); await wait(0.6);
  camera(1.25, 0.6, 0.7); await spokenOut(); camera(); await wait(0.3);
});

if (wanted("sales")) await scene("sales", async () => {
  chapter("Sales pipeline"); await say("The sales pipeline follows every deal, from the first message to the payment, so you know who to call next.");
  await menu("Audience & CRM", "Sales pipeline"); await cut(settle); await wait(1.2);
  await click(page.getByText("College fest hoodies, 60 pieces").first()); await spokenOut(); await page.keyboard.press("Escape"); await wait(0.4);
});

if (wanted("reminders")) await scene("reminders", async () => {
  chapter("Reminders"); await say("Auto reminders bring people back: a payment that is due, a visit tomorrow, or a plan to renew.");
  await menu("AI & Automation", "Auto reminders"); await cut(settle); await wait(0.6);
  await click(page.getByText("Start from a recipe").first()); await wait(0.8); await spokenOut(); await page.keyboard.press("Escape");
});

if (wanted("more")) await scene("more", async () => {
  chapter("More ways to reach people"); await say("Drip sequences send a series of messages, such as a welcome today and a tip after two days.");
  await open("/drip-sequences", true); await point(page.getByText("Create sequence").first()); await spokenOut();
  await open("/review-requests"); await say("Ask happy customers for a review, with your review link."); await moveTo(640, 480); await wheel(420, 1); await spokenOut();
  await open("/email-marketing"); await say("You can also send email and SMS, and plan social posts, from the same workspace."); await moveTo(640, 420); await wait(2);
  await open("/social");
});

if (wanted("connect")) await scene("connect", async () => {
  chapter("Integrations"); await say("Connect the tools you already use, such as your online store, your sheets, your calendar and your payment gateway.");
  await menu("Commerce & Growth", "Integrations"); await cut(settle); await wait(0.6); await moveTo(720, 470); await wheel(1500, 4); await spokenOut();
  await open("/lead-sources");
  await say("Lead sources bring enquiries from property portals, directories and your website form straight into your contacts."); await wait(0.5); await point(page.getByText("Add lead source").first()); await spokenOut();
  await open("/chat-widgets");
  await say("Growth tools add a WhatsApp button to your website, or a QR code for your shop counter."); await wait(0.5); await moveTo(940, 520); await spokenOut();
});

if (wanted("ads")) await scene("ads", async () => {
  chapter("Ads"); await say("Connect Meta Ads to run ads that open a WhatsApp chat, and see which ad brought each customer.");
  await menu("Ads & growth", "WhatsApp Ads"); await cut(settle); await wait(0.8); await moveTo(700, 420); await spokenOut();
});

if (wanted("team")) await scene("team", async () => {
  chapter("Team and roles"); await say("Invite your team and choose what each person can see and do.");
  await menu("Conversations", "Agents & roles"); await cut(settle); await wait(0.6); await point(page.getByText("Arjun Nair").first()); await spokenOut();
});

if (wanted("reports")) await scene("reports", async () => {
  chapter("Reports"); await say("Reports show your messages, your reply time and the work of each person, so you can see what to improve.");
  await menu("Overview", "Analytics & Reports"); await cut(settle); await wait(0.6);
  await moveTo(720, 470); await wheel(560, 1.6); await wait(1);
  await open("/reports/agents"); await wait(1.4);
});

if (wanted("developer")) await scene("developer", async () => {
  chapter("For developers"); await say("Developers can create an API key and connect their own software.");
  await menu("Account", "Developer"); await cut(settle); await wait(0.6); await moveTo(700, 400); await spokenOut();
});

if (wanted("billing")) await scene("billing", async () => {
  chapter("Billing"); await say("Billing shows your plan and your credits. WhatsApp message charges are paid to Meta, not to us.");
  await open("/dashboard/billing", true); await look(420); await spokenOut();
});

if (wanted("app")) await scene("app", async () => {
  chapter("Mobile app"); await say("Reply from anywhere with the Android app, or add the inbox to your iPhone Home Screen.");
  await open("/mobile", true); await wait(0.6); await look(420); await spokenOut();
});

chapter("Start"); await say("That is Nexadly. Create your free account, and connect your number when you are ready.");
await spokenOut(); await wait(1.2);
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
const band = (item) => `<div style="position:absolute;left:128px;right:128px;bottom:0;height:116px;display:flex;align-items:center;gap:26px;font-size:30px;line-height:1.3"><b style="flex:none;border-radius:99px;background:#86efac;color:#06281b;padding:9px 22px;font-size:25px">${item.chapter}</b><span style="font-weight:600;text-wrap:balance">${item.text}</span><small style="margin-left:auto;flex:none;font-size:20px;color:#8fb5a3">Sample shop</small></div>`;
const stepCard = (item) => `<div style="position:absolute;inset:0;background:#082a1f;display:grid;place-content:center;gap:54px"><h1 style="margin:0;text-align:center;font-size:70px;letter-spacing:-2px">Connect WhatsApp with Meta</h1><ol style="display:flex;gap:26px;margin:0;padding:0;list-style:none">${item.steps.map((step, index) => `<li style="width:${item.steps.length > 3 ? 370 : 450}px;box-sizing:border-box;border:2px solid #2f6b50;border-radius:28px;background:#0d3a2b;padding:38px 34px;font-size:36px;font-weight:650;line-height:1.25"><span style="display:grid;place-items:center;width:62px;height:62px;border-radius:99px;background:#86efac;color:#06281b;font-size:30px;margin-bottom:30px">${item.steps.length > 3 ? index + 1 : "✓"}</span>${step}</li>`).join("")}</ol></div>${band(item)}`;
for (const [index, item] of says.entries()) {
  const body = item.chapter === "Welcome" ? card("Inside Nexadly", "The real product, on a sample shop")
    : item.chapter === "Start" ? card("Try it yourself", "Start free. Connect your number when you are ready.")
    : item.steps ? stepCard(item) : band(item);
  await plain.setContent(`<body style="margin:0;color:#fff;font-family:Inter,-apple-system,Helvetica,sans-serif;background:transparent">${body}</body>`);
  await plain.evaluate(() => Promise.all([...document.images].map((image) => image.decode())));
  const file = `caption-${String(index).padStart(2, "0")}.png`;
  await plain.screenshot({ path: `${out}/${file}`, omitBackground: true });
  film.captions.push({ t: item.t, file });
}
writeFileSync(`${out}/timeline.json`, JSON.stringify({ length, ...film, voices: says.map(({ t, text }) => ({ t, file: spoken.get(text).file })) }));
writeFileSync(`${out}/chapters.json`, JSON.stringify({ length, chapters, says }, null, 1));
const stamp = (time) => new Date(time * 1000).toISOString().slice(11, 23);
writeFileSync(`${out}/captions.vtt`, `WEBVTT\n\n${says.map((item, index) => `${stamp(item.t)} --> ${stamp(Math.min(says[index + 1]?.t ?? length, item.t + spoken.get(item.text).seconds + 1.5))}\n${item.text}\n`).join("\n")}`);
console.log(`${length.toFixed(1)} seconds, ${film.shots.length} of ${raw.length} pictures${failed.length ? `, problems in: ${failed.join(", ")}` : ""}`);
console.log(chapters.map((item) => `${item.at.toFixed(1)} ${item.name}`).join(" | "));
await Promise.all([browser.close(), plainBrowser.close()]);
process.exitCode = failed.length ? 1 : 0;
