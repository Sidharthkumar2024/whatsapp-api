import { expect, test } from "@playwright/test";

const policies = [
  ["/privacy-policy", "Privacy Policy"],
  ["/terms-and-conditions", "Terms & Conditions"],
  ["/refund-cancellation", "Refund & Cancellation"],
  ["/data-deletion", "Data Deletion Instructions"],
] as const;

test("public policies expose readable content, canonical URLs and deletion contact without sign-in", async ({ page, request }) => {
  for (const [path, title] of policies) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(200);
    const html = await response.text();
    expect(html).toContain("Nexadly Technologies Private Limited");
    expect(html).toContain("hello@nexadly.com");
    expect(html).toContain("NEXADLY TECHNOLOGIES PRIVATE LIMITED");
    expect(html).toContain("D-13 KHNO.62/10/1, Nangli Vihar, Nangloi, New Delhi, West Delhi - 110041, Delhi, India");
    expect(html).toContain(`href="https://whatsapp.nexadly.com${path}"`);
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1, name: title, exact: true })).toBeVisible();
    await expect(page.locator("article")).toContainText("Last updated: 10 December 2026");
    await expect(page.locator("article")).toContainText("Registered office");
    await expect(page.locator("article")).toContainText("D-13 KHNO.62/10/1, Nangli Vihar, Nangloi, New Delhi, West Delhi - 110041, Delhi, India");
    await expect(page.locator('article a[href="mailto:hello@nexadly.com"]')).toBeVisible();
    for (const [link] of policies) await expect(page.locator(`footer a[href="${link}"]`)).toHaveCount(1);
  }
  const sitemap = await request.get("/sitemap.xml");
  expect(sitemap.status()).toBe(200);
  const xml = await sitemap.text();
  for (const [path] of policies) expect(xml).toContain(`https://whatsapp.nexadly.com${path}</loc>`);
  await page.goto("/data-deletion");
  await expect(page.locator("article")).toContainText("Removing access and requesting deletion");
  await expect(page.locator("article")).toContainText("does not claim that submitting an email instantly or automatically erases all data");
  await page.goto("/refund-cancellation");
  await expect(page.locator("article")).toContainText("does not add a universal refund window");
  await expect(page.locator("article")).toContainText("Cancelling Nexa Flow does not automatically cancel those provider services");
  await page.goto("/privacy-policy");
  await expect(page.locator("article")).toContainText("does not use a shared Nexadly credit line");
});

test("policy actions fit a phone and published CMS content retains its existing precedence", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/data-deletion");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
  const email = page.locator('article a[href="mailto:hello@nexadly.com"]');
  await email.scrollIntoViewIfNeeded();
  await expect(email).toBeVisible();
  const box = await email.boundingBox();
  expect(box?.height).toBeGreaterThanOrEqual(44);
  expect((box?.x ?? -1) + (box?.width ?? 1000)).toBeLessThanOrEqual(375);
  await page.screenshot({ path: testInfo.outputPath("data-deletion-phone.png"), fullPage: true });
  await page.route("**/api/v1/public/cms/LEGAL/privacy-policy", route => route.fulfill({
    json: { success: true, data: { title: "Published workspace privacy", excerpt: "An explicitly published CMS version.", body: "Reviewed policy content from the public CMS.", publishedAt: null } },
  }));
  await page.goto("/privacy-policy");
  await expect(page.getByRole("heading", { level: 1, name: "Published workspace privacy" })).toBeVisible();
  await expect(page.locator("article")).toContainText("Reviewed policy content from the public CMS.");
});
