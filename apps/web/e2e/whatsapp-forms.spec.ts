import { expect, test, type Page } from "@playwright/test";

const formsPath = "/api/v1/whatsapp-forms";
const questions = [
  { id: "name", type: "SHORT_ANSWER", label: "Your name", required: true },
  { id: "email", type: "EMAIL", label: "Email", required: false },
  { id: "date", type: "DATE", label: "Preferred date", required: true },
];

async function mockForms(page: Page, baseURL: string, published = false) {
  const origin = new URL(baseURL).origin;
  const state = {
    form: {
      id: "form-1", name: "Appointment request", description: null, questions: [...questions],
      status: published ? "PUBLISHED" : "DRAFT", metaFlowId: published ? "meta-form-1" : null,
    },
    previewMethods: [] as string[],
    saves: 0,
  };
  await page.addInitScript(() => localStorage.setItem("nx_access", "mock-workspace-access"));
  await page.route("**/*", async (route) => {
    const request = route.request();
    const { pathname, origin: requestOrigin } = new URL(request.url());
    if (!pathname.startsWith("/api/v1/")) {
      return requestOrigin === origin ? route.continue() : route.abort();
    }
    const headers = {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "Access-Control-Allow-Methods": "GET, POST, PATCH, OPTIONS",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const success = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (pathname === "/api/v1/auth/me") {
      return success({ user: { id: "operator", tenantId: "fixture", email: "operator@example.test", name: "Operator", role: "BUSINESS_ADMIN" } });
    }
    if (pathname === formsPath) return success([state.form]);
    if (pathname === `${formsPath}/${state.form.id}/flow-json`) {
      state.previewMethods.push(request.method());
      const form: typeof state.form = request.method() === "POST" ? request.postDataJSON() : state.form;
      return success({ screens: [{ title: form.name, fields: form.questions.map(({ label }) => label) }] });
    }
    if (pathname === `${formsPath}/${state.form.id}` && request.method() === "PATCH") {
      state.saves += 1;
      state.form = { ...state.form, ...request.postDataJSON() };
      return success(state.form);
    }
    return route.fulfill({ headers, status: 404, json: { success: false, error: { message: "Outside this fixture." } } });
  });
  await page.goto("/whatsapp-forms");
  return state;
}

test("reorders a draft by keyboard and native pointer drag, previews unsaved JSON, then saves the new order", async ({ page, baseURL }) => {
  if (!baseURL) throw new Error("The forms test requires a base URL.");
  const state = await mockForms(page, baseURL);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  const fields = page.getByRole("group", { name: /^Field \d+$/ });
  const preview = page.getByRole("region", { name: "WhatsApp form preview" });
  await expect(page.getByRole("button", { name: "Move Your name up" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Move Preferred date down" })).toBeDisabled();
  const move = page.getByRole("button", { name: "Move Your name down" });
  await move.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Field 1 label")).toHaveValue("Email");
  await expect(page.getByText("Your name moved to position 2.")).toHaveCount(1);

  await fields.nth(0).getByTestId("form-field-drag-handle").dragTo(fields.nth(2));
  await expect(page.getByLabel("Field 1 label")).toHaveValue("Your name");
  await expect(page.getByLabel("Field 2 label")).toHaveValue("Preferred date");
  await expect(page.getByLabel("Field 3 label")).toHaveValue("Email");
  const phoneText = await preview.innerText();
  expect(phoneText.indexOf("Your name")).toBeLessThan(phoneText.indexOf("Preferred date"));
  expect(phoneText.indexOf("Preferred date")).toBeLessThan(phoneText.indexOf("Email"));

  await page.getByRole("button", { name: "Flow JSON" }).click();
  const dialog = page.getByRole("dialog", { name: "Meta WhatsApp Flow JSON" });
  await expect(dialog.getByText("Generated from your current draft.", { exact: false })).toBeVisible();
  const json = JSON.parse(await dialog.locator("pre").innerText());
  expect(json.screens[0].fields).toEqual(["Your name", "Preferred date", "Email"]);
  expect(state.previewMethods).toEqual(["POST"]);
  expect(state.saves).toBe(0);
  expect(state.form.questions.map(({ id }) => id)).toEqual(["name", "email", "date"]);
  await dialog.getByRole("button", { name: "Close" }).click();

  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("Saved.", { exact: true })).toBeVisible();
  expect(state.saves).toBe(1);
  expect(state.form.questions.map(({ id }) => id)).toEqual(["name", "date", "email"]);
  await page.getByRole("button", { name: "All forms", exact: false }).click();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(page.getByLabel("Field 3 label")).toHaveValue("Email");
});

test("keeps Meta-published forms locked and previews their stored JSON", async ({ page, baseURL }) => {
  if (!baseURL) throw new Error("The forms test requires a base URL.");
  const state = await mockForms(page, baseURL, true);
  await page.getByRole("button", { name: "View", exact: true }).click();
  await expect(page.getByRole("button", { name: "Duplicate to edit" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Move Email up" })).toBeDisabled();
  await expect(page.getByTestId("form-field-drag-handle")).toHaveCount(0);
  await page.getByRole("button", { name: "Flow JSON" }).click();
  await expect(page.getByRole("dialog").getByText("Generated from the saved form.")).toBeVisible();
  expect(state.previewMethods).toEqual(["GET"]);
  expect(state.saves).toBe(0);
});
