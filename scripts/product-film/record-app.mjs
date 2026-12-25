// Records the real app, signed in, on a throwaway sample shop, and writes the
// pictures, camera moves and captions that compose.swift turns into the film.
//
//   1. TOUR_DATABASE_URL=… node seed-sample.mjs        (fresh sample shop)
//   2. TOUR_PASSWORD=… node record-app.mjs <folder>    (this file)
//      LESSON=<id> records one short lesson from lessons.mjs instead of the tour.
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

// ---- Script: the full tour, or one lesson for the Learn hub (LESSON=<id>). ----
const lessonId = process.env.LESSON;
const source = lessonId ? "./lessons.mjs" : "./tour.mjs";
const module = await import(source);
const lesson = lessonId ? module.LESSONS.find(({ id }) => id === lessonId) : null;
if (lessonId && !lesson) throw new Error(`No lesson called ${lessonId}`);
const script = lesson ? { default: (stage) => module.play(lesson, stage) } : module;
const spokenText = lesson ? `${lesson.intro}${lesson.run}${lesson.outro}` : readFileSync(fileURLToPath(new URL(source, import.meta.url)), "utf8");

// ---- Voice: every line is ready, with its length, before the recording starts. ----
const voices = process.env.NARRATION ?? `${out}/voice`;
mkdirSync(voices, { recursive: true });
const voiceName = (text) => createHash("sha1").update(text).digest("hex").slice(0, 12);
const spoken = new Map();
for (const [, text] of spokenText.matchAll(/await say\("([^"]+)"/g)) {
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
await context.addInitScript(() => { try { localStorage.setItem("nx-christmas-offer-2026", "1"); } catch { /* No storage on this page. */ } });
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

const stage = { page, site, scene, wanted, chapter, say, spokenOut, menu, button, settle, cut, wait, open, look, point, click, type, wheel, moveTo, camera, lookAt };
await script.default(stage);
await spokenOut(); await wait(1);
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
const stepCard = (item) => `<div style="position:absolute;inset:0;background:#082a1f;display:grid;place-content:center;gap:54px"><h1 style="margin:0;text-align:center;font-size:70px;letter-spacing:-2px">${lesson?.steps ?? "Connect WhatsApp with Meta"}</h1><ol style="display:flex;gap:26px;margin:0;padding:0;list-style:none">${item.steps.map((step, index) => `<li style="width:${item.steps.length > 3 ? 370 : 450}px;box-sizing:border-box;border:2px solid #2f6b50;border-radius:28px;background:#0d3a2b;padding:38px 34px;font-size:36px;font-weight:650;line-height:1.25"><span style="display:grid;place-items:center;width:62px;height:62px;border-radius:99px;background:#86efac;color:#06281b;font-size:30px;margin-bottom:30px">${item.steps.length > 3 ? index + 1 : "✓"}</span>${step}</li>`).join("")}</ol></div>${band(item)}`;
for (const [index, item] of says.entries()) {
  const body = item.chapter === "Welcome" ? card(lesson?.title ?? "Inside Nexadly", lesson ? "Nexadly Learn" : "The real product, on a sample shop")
    : item.chapter === "Start" ? card(lesson ? "You are ready" : "Try it yourself", lesson ? "More lessons at whatsapp.nexadly.com/learn" : "Start free. Connect your number when you are ready.")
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
