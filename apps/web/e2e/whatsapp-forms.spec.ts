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
    responsePages: [] as number[],
    saves: 0,
  };
  await page.addInitScript(() => localStorage.setItem("nx_access", "mock-workspace-access"));
  await page.route("**/*", async (route) => {
    const request = route.request();
    const { pathname, origin: requestOrigin, searchParams } = new URL(request.url());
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
    if (pathname === formsPath) {
      if (request.method() !== "POST") return success([state.form]);
      state.form = { ...request.postDataJSON(), id: "form-1", status: "DRAFT", metaFlowId: null };
      return success(state.form);
    }
    if (pathname === `${formsPath}/${state.form.id}/flow-json`) {
      state.previewMethods.push(request.method());
      const form: typeof state.form = request.method() === "POST" ? request.postDataJSON() : state.form;
      return success({ screens: [{ title: form.name, fields: form.questions.map(({ label }) => label) }] });
    }
    if (pathname === `${formsPath}/${state.form.id}/responses`) {
      const pageNumber = Number(searchParams.get("page"));
      state.responsePages.push(pageNumber);
      const contactName = pageNumber === 1 ? "First response" : "Later response";
      return success({
        total: 26, page: pageNumber, pageSize: 25,
        items: [{ id: `response-${pageNumber}`, contactName, submittedAt: null, answers: {} }],
      });
    }
    if (pathname === `${formsPath}/${state.form.id}` && request.method() === "PATCH") {
      state.saves += 1;
      state.form = { ...state.form, ...request.postDataJSON() };
      return success(state.form);
    }
    if (pathname === `${formsPath}/${state.form.id}/publish` && request.method() === "POST") {
      state.form = { ...state.form, status: "PUBLISHED", metaFlowId: "meta-form-1" };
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
  const previewJson = page.getByRole("region", { name: "Meta WhatsApp Flow JSON" });
  await expect(previewJson.getByText("Generated from your current draft.", { exact: false })).toBeVisible();
  const json = JSON.parse(await previewJson.locator("pre").innerText());
  expect(json.screens[0].fields).toEqual(["Your name", "Preferred date", "Email"]);
  expect(state.previewMethods).toEqual(["POST"]);
  expect(state.saves).toBe(0);
  expect(state.form.questions.map(({ id }) => id)).toEqual(["name", "email", "date"]);
  await page.getByRole("button", { name: "Build", exact: true }).click();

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
  const previewJson = page.getByRole("region", { name: "Meta WhatsApp Flow JSON" });
  await expect(previewJson.getByText("Generated from the saved form.")).toBeVisible();
  await expect(previewJson.locator("pre")).toContainText("Appointment request");
  expect(state.previewMethods).toEqual(["GET"]);
  expect(state.saves).toBe(0);
});

test("opens paginated responses for the selected form and keeps its unsaved editor fields", async ({ page, baseURL }) => {
  if (!baseURL) throw new Error("The forms test requires a base URL.");
  const state = await mockForms(page, baseURL);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByLabel("Field 1 label").fill("Unsaved name");
  await page.getByRole("button", { name: "Responses", exact: true }).click();
  const responses = page.getByRole("region", { name: "Form responses" });
  await expect(responses.getByText("First response")).toBeVisible();
  await expect(responses.getByRole("columnheader", { name: "Your name" })).toBeVisible();
  await responses.getByRole("button", { name: "Next" }).click();
  await expect(responses.getByText("Later response")).toBeVisible();
  await expect(responses.getByRole("button", { name: "Next" })).toBeDisabled();
  expect([...new Set(state.responsePages)]).toEqual([1, 2]);
  await page.getByRole("button", { name: "Build", exact: true }).click();
  await expect(page.getByLabel("Field 1 label")).toHaveValue("Unsaved name");
  expect(state.saves).toBe(0);
});

test("starts a form, publishes the edited draft, and shows the resulting locked form", async ({ page, baseURL }) => {
  if (!baseURL) throw new Error("The forms test requires a base URL.");
  const state = await mockForms(page, baseURL);
  await page.getByRole("button", { name: "New form", exact: true }).click();
  await page.getByRole("button", { name: /Blank form/ }).click();
  const title = page.getByRole("textbox", { name: "Form title" });
  await title.fill("Website enquiry");
  await page.getByRole("button", { name: "Text input", exact: true }).click();
  await page.getByLabel("Field 1 label").fill("Full name");
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(page.getByText("Form published to WhatsApp.")).toBeVisible();
  await expect(title).toBeDisabled();
  await expect(page.getByRole("button", { name: "Duplicate to edit" })).toBeVisible();
  expect(state.form).toMatchObject({ name: "Website enquiry", status: "PUBLISHED", questions: [{ label: "Full name" }] });
  expect(state.saves).toBe(1);
});

test("blocks duplicate test sends and keeps the recipient available to retry a failure", async ({ page, baseURL }) => {
  if (!baseURL) throw new Error("The forms test requires a base URL.");
  await mockForms(page, baseURL, true);
  const origin = new URL(baseURL).origin;
  const requests: unknown[] = [];
  let releaseFirstResponse!: () => void;
  const firstResponse = new Promise<void>((resolve) => { releaseFirstResponse = resolve; });

  await page.route(`**${formsPath}/form-1/send`, async (route) => {
    const request = route.request();
    if (request.method() !== "POST") return route.fallback();
    requests.push(request.postDataJSON());
    const headers = { "Access-Control-Allow-Origin": origin };
    if (requests.length === 1) {
      await firstResponse;
      return route.fulfill({ headers, status: 503, json: { success: false, error: { message: "Send temporarily unavailable." } } });
    }
    return route.fulfill({ headers, json: { success: true, data: { responseId: "response-1" } } });
  });

  try {
    await page.getByRole("button", { name: "Send test", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Send “Appointment request”" });
    const recipient = dialog.getByRole("textbox", { name: "WhatsApp number" });
    const send = dialog.getByRole("button", { name: "Send", exact: true });
    await expect(send).toBeDisabled();
    await recipient.fill("+12025550183");
    await send.evaluate((button: HTMLButtonElement) => { button.click(); button.click(); });
    await expect.poll(() => requests).toEqual([{ phoneNumber: "+12025550183" }]);
    await expect(dialog.getByRole("button", { name: "Sending…" })).toBeDisabled();
    await expect(dialog.getByRole("button", { name: "Cancel" })).toBeDisabled();
    await expect(recipient).toBeDisabled();
    await page.mouse.click(2, 2);
    await expect(dialog).toBeVisible();

    releaseFirstResponse();
    await expect(dialog.getByRole("alert")).toHaveText("Send temporarily unavailable.");
    await expect(recipient).toBeEnabled();
    await expect(recipient).toHaveValue("+12025550183");
    await send.click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText("Form sent to +12025550183.")).toBeVisible();
    expect(requests).toEqual([{ phoneNumber: "+12025550183" }, { phoneNumber: "+12025550183" }]);
  } finally {
    releaseFirstResponse();
  }
});
