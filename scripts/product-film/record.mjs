// Renders film.html to numbered JPEG frames. Needs the local website running,
// because the film uses its logo and sample product picture.
//   node record.mjs <output folder> [frames per second] [comma separated seconds]
import { createRequire } from "node:module";
import { mkdirSync, readFileSync } from "node:fs";
import { cpus } from "node:os";
const { chromium } = createRequire(new URL("../../apps/web/package.json", import.meta.url))("@playwright/test");
const [out, fps = "30", only] = process.argv.slice(2);
const site = process.env.FILM_SITE ?? "http://localhost:3300";
mkdirSync(out, { recursive: true });
const html = readFileSync(new URL("film.html", import.meta.url), "utf8");
const browser = await chromium.launch();
const open = async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1.5 });
  await page.route(`${site}/__film`, (route) => route.fulfill({ contentType: "text/html", body: html }));
  await page.goto(`${site}/__film`);
  await page.evaluate(() => Promise.all([document.fonts.load("700 20px Inter"), document.fonts.load("500 20px Inter"), document.fonts.ready, ...[...document.images].map((image) => image.decode())]));
  return page;
};
const first = await open();
const length = await first.evaluate(() => window.DURATION);
const times = only ? only.split(",").map(Number) : Array.from({ length: length * Number(fps) }, (_, index) => index / Number(fps));
let next = 0;
const work = async (page) => {
  while (next < times.length) {
    const index = next++;
    await page.evaluate((time) => window.seek(time), times[index]);
    await page.screenshot({ path: `${out}/${String(index).padStart(5, "0")}.jpg`, type: "jpeg", quality: 93, animations: "allow" });
  }
};
const helpers = Math.min(6, Math.max(1, Math.floor(cpus().length / 2)));
await Promise.all([work(first), ...Array.from({ length: helpers - 1 }, async () => work(await open()))]);
console.log(`${times.length} frames`);
await browser.close();
