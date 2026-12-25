import { expect, test } from "@playwright/test";

test("Learn shows short films by topic and opens the guide with its film", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 830 });
  await page.goto("/learn");
  const shelf = page.getByRole("region", { name: "Watch and learn" });
  await expect(shelf.getByRole("link", { name: /Connect your WhatsApp number/ })).toBeVisible();
  await shelf.getByRole("button", { name: "Partners and white label" }).click();
  await expect(shelf.getByRole("listitem")).toHaveCount(5);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await shelf.getByRole("link", { name: /White label: connect your domain/ }).click();
  await expect(page).toHaveURL(/\/learn\/guide\/white-label-domain$/);
  const film = page.getByLabel("Film: White label: connect your domain");
  await expect(film).toBeVisible();
  // Nothing downloads until someone presses play.
  expect(await film.getAttribute("preload")).toBe("none");
  for (const kind of ["mp4", "vtt", "jpg"]) expect((await page.request.head(`/demos/learn/white-label-domain.${kind}`)).status(), kind).toBe(200);
});

test("Learn search finds the support ticket guide", async ({ page }) => {
  await page.goto("/learn/search");
  await page.getByRole("searchbox", { name: "Search guides and API docs" }).fill("raise ticket");
  await expect(page.getByRole("region", { name: "Search results" }).getByText("Raise a support ticket", { exact: true })).toBeVisible();
});
