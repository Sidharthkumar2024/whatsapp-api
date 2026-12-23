import { expect, test } from "@playwright/test";
import { ANDROID_PREVIEW_APK_URL, ANDROID_PREVIEW_VERSION } from "../src/lib/portalLinks";

test("mobile page presents native availability and keeps browser guides secondary", async ({ page }) => {
  await page.goto("/mobile");
  await expect(page.getByRole("heading", { level: 1, name: "Your team inbox. Ready to go." })).toBeVisible();
  const download = page.getByRole("link", { name: "Play Store — current Android APK download", exact: true });
  await expect(download).toHaveAttribute("href", ANDROID_PREVIEW_APK_URL);
  await expect(download).toHaveAttribute("href", `https://whatsapp.nexadly.com/downloads/Nexa-Flow-Preview-${ANDROID_PREVIEW_VERSION}.apk`);
  await expect(page.getByText(`Android preview ${ANDROID_PREVIEW_VERSION}`, { exact: false })).toBeVisible();
  expect((await download.boundingBox())?.height).toBeGreaterThanOrEqual(48);

  const apps = page.getByRole("region", { name: "Native mobile apps" });
  await expect(apps).toContainText("open Notification settings from your Inbox account menu, choose Set up alerts and allow notifications.");
  await expect(apps).toContainText("The native iPhone app is not available for download yet.");
  await expect(apps.getByRole("link", { name: /iPhone|TestFlight|App Store/ })).toHaveCount(0);

  const guides = page.getByRole("region", { name: "Optional browser shortcuts" });
  await expect(guides).toContainText("They do not install the native Android or iPhone app.");
  for (const browser of ["Chrome", "Safari"]) {
    const guide = guides.getByRole("link", { name: `${browser} shortcut guide` });
    await guide.scrollIntoViewIfNeeded();
    await expect(guide).toBeVisible();
    await expect(guide).toHaveAttribute("target", "_blank");
    await expect(guide).toHaveAttribute("rel", "noopener noreferrer");
    expect((await guide.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    expect(await guide.evaluate((element) => getComputedStyle(element).textDecorationLine)).not.toContain("underline");
    await guide.focus();
    await expect(guide).toBeFocused();
  }

  await page.getByRole("textbox", { name: "Preview reply" }).fill("Native app preview");
  await page.getByRole("button", { name: "Send preview reply" }).click();
  await expect(page.getByRole("log", { name: "Preview replies" })).toContainText("Native app preview");
  await page.screenshot({ path: test.info().outputPath("nexa-mobile-page-native-desktop.png"), fullPage: true });
});

test("native download and browser guide buttons fit a narrow phone", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/mobile");
  const download = page.getByRole("link", { name: "Play Store — current Android APK download", exact: true });
  await expect(download).toBeVisible();
  const button = await download.boundingBox();
  expect(button?.height).toBeGreaterThanOrEqual(48);
  expect((button?.x ?? -1) + (button?.width ?? 1000)).toBeLessThanOrEqual(375);
  const guides = page.getByRole("region", { name: "Optional browser shortcuts" });
  await guides.scrollIntoViewIfNeeded();
  for (const guide of await guides.getByRole("link").all()) {
    const bounds = await guide.boundingBox();
    expect(bounds?.height).toBeGreaterThanOrEqual(44);
    expect((bounds?.x ?? -1) + (bounds?.width ?? 1000)).toBeLessThanOrEqual(375);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(download).toBeInViewport();
  await page.screenshot({ path: test.info().outputPath("nexa-mobile-page-native-phone.png"), fullPage: true });
});
