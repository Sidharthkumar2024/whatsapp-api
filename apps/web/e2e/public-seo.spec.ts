import { expect, test } from "@playwright/test";
import { featurePages } from "../src/components/marketing/data";
import { INDUSTRIES } from "../src/components/marketing/industries";
import { mkdir } from "node:fs/promises";

function tagAttribute(html: string, tag: string, identity: string, attribute: string) {
  const element = html.match(new RegExp(`<${tag}\\b(?=[^>]*${identity})[^>]*>`, "i"))?.[0] ?? "";
  return element.match(new RegExp(`\\b${attribute}="([^"]*)"`, "i"))?.[1] ?? "";
}

test("public page metadata has unique titles, descriptions and canonical paths", async ({ request }) => {
  test.setTimeout(120000);
  const paths = ["/", "/features", "/industries", "/pricing", "/partners", "/docs", "/learn", "/mobile", "/contact-us", "/privacy-policy", "/compare", "/whatsapp-cost-calculator",
    ...Object.keys(featurePages).map(slug => `/features/${slug}`), ...INDUSTRIES.map(industry => `/industries/${industry.slug}`),
    "/learn/guide/connected-channels", "/learn/guide/shopify-commerce", "/learn/guide/comment-to-dm"];
  const titles = new Set<string>();
  const descriptions = new Set<string>();
  const canonicalOrigins = new Set<string>();
  for (const path of paths) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(200);
    const html = await response.text();
    const title = html.match(/<title>([^<]+)<\/title>/)?.[1] ?? "";
    const description = tagAttribute(html, "meta", 'name="description"', "content");
    const canonical = tagAttribute(html, "link", 'rel="canonical"', "href");
    const robots = tagAttribute(html, "meta", 'name="robots"', "content");
    expect(title, path).toContain("Nexadly");
    expect(description.length, path).toBeGreaterThan(30);
    expect(titles.has(title), `Duplicate title: ${path}`).toBe(false);
    expect(descriptions.has(description), `Duplicate description: ${path}`).toBe(false);
    expect(new URL(canonical).protocol, path).toBe("https:");
    expect(new URL(canonical).pathname, path).toBe(path);
    expect(robots, path).not.toContain("noindex");
    expect(robots, path).toContain("index");
    titles.add(title); descriptions.add(description); canonicalOrigins.add(new URL(canonical).origin);
  }
  expect(canonicalOrigins.size).toBe(1);
});

test("sitemap covers content inventories and excludes authentication and private portals", async ({ request }) => {
  const response = await request.get("/sitemap.xml");
  expect(response.status()).toBe(200);
  const xml = await response.text();
  const urls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match => new URL(match[1]));
  const paths = urls.map(url => url.pathname);
  for (const path of ["/", "/features", "/solutions", "/solutions/marketing", "/integration-library", "/integration-library/shopify", "/partners/reseller", "/partners/white-label", "/industries", "/docs", "/learn", ...Object.keys(featurePages).map(slug => `/features/${slug}`), ...INDUSTRIES.map(industry => `/industries/${industry.slug}`), "/learn/guide/shopify-commerce", "/learn/guide/comment-to-dm", "/learn/guide/connected-channels"]) expect(paths, path).toContain(path);
  for (const path of ["/login", "/signup", "/dashboard", "/partner/dashboard", "/integrations/shopify", "/learn/search"]) expect(paths, path).not.toContain(path);
  expect(new Set(paths).size).toBe(paths.length);
  const robots = await request.get("/robots.txt");
  expect(robots.status()).toBe(200);
  expect(await robots.text()).toContain("Disallow: /api/");
  expect(await robots.text()).toContain("/sitemap.xml");
});

test("authentication, search and private account pages publish noindex", async ({ request }) => {
  for (const path of ["/login", "/signup", "/dashboard", "/partner/dashboard", "/integrations/shopify", "/learn/search"]) {
    const response = await request.get(path);
    expect(response.status(), path).toBeLessThan(400);
    expect(tagAttribute(await response.text(), "meta", 'name="robots"', "content"), path).toContain("noindex");
  }
});

test("structured data describes the real organization and existing page breadcrumbs", async ({ request }) => {
  const parse = (html: string) => [...html.matchAll(/<script\b[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].map(match => JSON.parse(match[1]));
  const home = parse(await (await request.get("/")).text());
  const graph = home.find(value => value["@graph"])?.["@graph"] ?? [];
  expect(graph.map((item: Record<string, unknown>) => item["@type"])).toEqual(["Organization", "WebSite"]);
  expect(graph[0].name).toBe("Nexadly Technologies Private Limited");
  expect(JSON.stringify(graph)).not.toMatch(/aggregateRating|reviewRating|offers/);
  for (const path of ["/features/comment-to-dm", "/industries/online-stores"]) {
    const data = parse(await (await request.get(path)).text());
    const breadcrumbs = data.find(value => value["@type"] === "BreadcrumbList");
    expect(breadcrumbs.itemListElement.map((item: { position: number }) => item.position)).toEqual([1, 2, 3]);
    expect(new URL(breadcrumbs.itemListElement[2].item).pathname).toBe(path);
  }
});

test("Docs and Learn surface delivered workflow guides without implying live provider completion", async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith("/api/")) return route.fulfill({ status: 503, json: { success: false } });
    return url.origin === origin ? route.continue() : route.abort();
  });
  await page.goto("/docs");
  await expect(page.getByRole("heading", { name: "Guides by channel" })).toBeVisible();
  for (const id of ["connected-channels", "shopify-commerce", "comment-to-dm"]) await expect(page.locator(`a[href="/learn/guide/${id}"]`)).toBeVisible();
  await page.goto("/learn");
  const navigation = page.getByRole("navigation", { name: "Product workflow guides" });
  await expect(navigation.getByRole("link", { name: "Shopify setup" })).toBeVisible();
  await Promise.all([
    page.waitForURL("**/learn/guide/shopify-commerce", { timeout: 20000 }),
    navigation.getByRole("link", { name: "Shopify setup" }).click(),
  ]);
  await expect(page.getByRole("heading", { level: 1, name: "Set up Shopify events and product imports" })).toBeVisible();
  await expect(page.getByText(/Neither activates messaging/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Open Shopify hub", exact: true }).first()).toHaveAttribute("href", "/integrations/shopify");
  await page.goto("/learn/search");
  await page.getByRole("searchbox", { name: "Search guides and API docs" }).fill("comment intent");
  await expect(page.locator("summary").filter({ hasText: "Create Instagram and Facebook Comment to DM rules" })).toBeVisible();
});

test("public Pricing separates configured plan quotas from channel setup requirements", async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const writes: string[] = [];
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (!url.pathname.startsWith("/api/")) return url.origin === origin ? route.continue() : route.abort();
    if (route.request().method() === "POST") writes.push(url.pathname);
    if (url.pathname === "/api/v1/pricing/plans") return route.fulfill({ headers: { "Access-Control-Allow-Origin": origin }, json: { success: true, data: [
      { id: "free", name: "STARTER", displayName: "Fixture Free", description: "Controlled catalog fixture", priceInPaisa: 0, billingCycle: "monthly", messageQuota: 1000, contactLimit: 100, agentLimit: 1, aiCreditsPerMonth: 0, campaignLimit: 1, connectedNumberLimit: 1, chatbotEnabled: false, creativeStudioEnabled: false, adsIntegrationEnabled: false, apiAccessEnabled: false, features: [] },
      { id: "solo", name: "SOLO", displayName: "Fixture Solo", description: "Controlled paid catalog fixture", priceInPaisa: 123400, billingCycle: "monthly", messageQuota: 2000, contactLimit: 250, agentLimit: 2, aiCreditsPerMonth: 10, campaignLimit: 3, connectedNumberLimit: 2, chatbotEnabled: true, creativeStudioEnabled: false, adsIntegrationEnabled: false, apiAccessEnabled: true, features: [] },
    ] } });
    return route.fulfill({ status: 503, headers: { "Access-Control-Allow-Origin": origin }, json: { success: false } });
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/pricing");
  await expect(page.getByText("Fixture Solo", { exact: true }).first()).toBeVisible();
  await expect(page.getByText(/1,234/).first()).toBeVisible();
  const channels = page.getByRole("region", { name: "Channels and your plan" });
  for (const name of ["WhatsApp", "Instagram", "Facebook Messenger", "Website live chat"]) await expect(channels.getByRole("heading", { name, exact: true })).toBeVisible();
  await expect(channels.getByText("Configuration required", { exact: true })).toHaveCount(4);
  await expect(channels.getByRole("heading", { name: "Telegram is unavailable" })).toBeVisible();
  await expect(channels.getByText(/catalog does not publish separate Instagram/)).toBeVisible();
  await expect(channels.getByRole("button")).toHaveCount(0);
  expect(writes).toEqual([]);
  await mkdir("/tmp/nexadly-public-navigation", { recursive: true });
  await channels.screenshot({ path: "/tmp/nexadly-public-navigation/pricing-channels.png" });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("template pages describe themselves, link onward and repeat no wording in search", async ({ request }) => {
  const html = await (await request.get("/template-library/support-case-assigned-hi")).text();
  expect(html.match(/<title>([^<]+)<\/title>/)?.[1]).toContain("WhatsApp template in Hindi");
  expect(html).toContain('href="/template-library/support-case-assigned"');
  expect(html.match(/<h1\b/g)).toHaveLength(1);
  const repeated = "/template-library/woocommerce-template-cod-confirmation";
  expect(tagAttribute(await (await request.get(repeated)).text(), "meta", 'name="robots"', "content")).toContain("noindex");
  expect(await (await request.get("/sitemap.xml")).text()).not.toContain(repeated);
});

test("films and the AI page list point at files and pages that exist", async ({ request }) => {
  for (const path of ["/product-tour", "/learn/guide/templates"]) {
    const html = await (await request.get(path)).text();
    const video = [...html.matchAll(/<script\b[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].map(match => JSON.parse(match[1])).find(value => value["@type"] === "VideoObject");
    expect(video.duration, path).toMatch(/^PT\d+M\d+S$/);
    for (const url of [video.contentUrl, video.thumbnailUrl[0]]) expect((await request.head(new URL(url).pathname)).status(), url).toBe(200);
  }
  const list = await request.get("/llms.txt");
  expect(list.status()).toBe(200);
  const paths = [...(await list.text()).matchAll(/\]\((https:[^)]+)\)/g)].map(match => new URL(match[1]).pathname);
  expect(paths.length).toBeGreaterThan(20);
  for (const path of paths) expect((await request.get(path)).status(), path).toBe(200);
});
