import { expect, test } from "@playwright/test";

test("mobile page gives Android and iPhone their own install paths", async ({ page }) => {
  await page.goto("/mobile");
  await expect(page.getByRole("heading", { level: 1, name: "Your team inbox. Ready to go." })).toBeVisible();
  const download = page.getByRole("link", { name: "Download Android preview", exact: true });
  await expect(download).toHaveAttribute("href", "https://whatsapp.nexadly.com/downloads/Nexa-Flow-Preview-0.2.1.apk");
  expect((await download.boundingBox())?.height).toBeGreaterThanOrEqual(48);

  const apps = page.getByRole("region", { name: "Choose your device" });
  const android = apps.getByRole("article", { name: "Android" });
  const iphone = apps.getByRole("article", { name: "iPhone" });
  const apk = android.getByRole("link", { name: "Download Android APK", exact: true });
  await expect(apk).toHaveAttribute("href", "https://whatsapp.nexadly.com/downloads/Nexa-Flow-Preview-0.2.1.apk");
  const inboxPreview = android.getByRole("link", { name: "Download Inbox preview (ARM64)", exact: true });
  await expect(inboxPreview).toHaveAttribute("href", "https://whatsapp.nexadly.com/downloads/Nexa-Flow-Inbox-Preview-0.2.1-arm64.apk");
  await expect(inboxPreview).toHaveAccessibleDescription(/Push notifications are unavailable in this build/);
  await expect(android).toContainText("Background push is disabled in this preview.");
  await expect(iphone).toContainText("The native iPhone release is awaiting Apple signing and TestFlight distribution.");
  await expect(iphone.getByRole("link", { name: "Open web inbox" })).toHaveAttribute("href", /\/inbox$/);
  await expect(iphone.getByRole("link", { name: /download|TestFlight|App Store/i })).toHaveCount(0);
  await expect(page.getByRole("link", { name: /Chrome shortcut guide/ })).toHaveCount(0);

  const instructions = iphone.getByText("Add to Home Screen in Safari", { exact: true });
  const guide = iphone.getByRole("link", { name: "Apple’s Safari guide" });
  await expect(guide).not.toBeVisible();
  await instructions.focus();
  await instructions.press("Enter");
  await expect(iphone).toContainText("Open as Web App");
  await expect(guide).toBeVisible();
  await expect(guide).toHaveAttribute("target", "_blank");
  await expect(guide).toHaveAttribute("rel", "noopener noreferrer");
  expect((await guide.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  await guide.focus();
  await expect(guide).toBeFocused();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: test.info().outputPath("nexa-mobile-page-native-desktop.png"), fullPage: true });

  await page.getByRole("textbox", { name: "Preview reply" }).fill("Native app preview");
  await page.getByRole("button", { name: "Send preview reply" }).click();
  await expect(page.getByRole("log", { name: "Preview replies" })).toContainText("Native app preview");
});

test("device actions and Safari instructions fit a narrow phone", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/mobile");
  const download = page.getByRole("link", { name: "Download Android preview", exact: true });
  await expect(download).toBeVisible();
  const button = await download.boundingBox();
  expect(button?.height).toBeGreaterThanOrEqual(48);
  expect((button?.x ?? -1) + (button?.width ?? 1000)).toBeLessThanOrEqual(375);
  const iphone = page.getByRole("article", { name: "iPhone" });
  await iphone.getByText("Add to Home Screen in Safari", { exact: true }).click();
  for (const action of [
    page.getByRole("link", { name: "Download Android APK", exact: true }),
    page.getByRole("link", { name: "Download Inbox preview (ARM64)", exact: true }),
    iphone.getByRole("link", { name: "Open web inbox", exact: true }),
    iphone.getByRole("link", { name: "Apple’s Safari guide", exact: true }),
  ]) {
    const bounds = await action.boundingBox();
    expect(bounds?.height).toBeGreaterThanOrEqual(48);
    expect(bounds?.x).toBeGreaterThanOrEqual(0);
    expect((bounds?.x ?? -1) + (bounds?.width ?? 1000)).toBeLessThanOrEqual(375);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(download).toBeInViewport();
  await page.screenshot({ path: test.info().outputPath("nexa-mobile-page-native-phone.png"), fullPage: true });
});
