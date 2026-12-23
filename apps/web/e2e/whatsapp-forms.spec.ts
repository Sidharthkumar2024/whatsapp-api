import { expect, test, type Page } from "@playwright/test";

const formsPath = "/api/v1/whatsapp-forms";
const questions: Array<{ id: string; type: string; label: string; required: boolean; contactAttributeId?: string }> = [
  { id: "name", type: "SHORT_ANSWER", label: "Your name", required: true },
  { id: "email", type: "EMAIL", label: "Email", required: false },
  { id: "date", type: "DATE", label: "Preferred date", required: true },
];
type FixtureScreen = { id: string; title: string; buttonLabel?: string; questions: typeof questions };

async function mockForms(page: Page, baseURL: string, published = false) {
  const origin = new URL(baseURL).origin;
  const state = {
    form: {
      id: "form-1", name: "Appointment request", description: null, questions: [...questions],
      status: published ? "PUBLISHED" : "DRAFT", metaFlowId: published ? "meta-form-1" : null,
      screens: undefined as FixtureScreen[] | undefined,
    },
    previewMethods: [] as string[],
    responsePages: [] as number[],
    importPages: [] as Array<string | null>,
    importedFlows: [] as string[],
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
    if (pathname === "/api/v1/custom-attributes" && searchParams.get("appliesTo") === "CONTACT") {
      return success([
        { id: "display", label: "Display name", type: "TEXT" },
        { id: "booking", label: "Booking date", type: "DATE" },
      ]);
    }
    if (pathname === formsPath) {
      if (request.method() !== "POST") return success([state.form]);
      const draft = request.postDataJSON();
      const withIds = (fields: typeof questions = [], prefix = "question") => fields.map((field, index) => ({ ...field, id: field.id ?? `${prefix}-${index}` }));
      const screens = draft.screens?.map((screen: FixtureScreen) => ({ ...screen, questions: withIds(screen.questions, screen.id) }));
      state.form = { ...draft, screens, questions: screens?.flatMap((screen: FixtureScreen) => screen.questions) ?? withIds(draft.questions), id: "form-1", status: "DRAFT", metaFlowId: null };
      return success(state.form);
    }
    if (pathname === `${formsPath}/meta-flows`) {
      const after = searchParams.get("after");
      state.importPages.push(after);
      if (!after) return success({ configured: true, flows: [{ id: "111111", name: "First flow", status: "PUBLISHED" }], nextCursor: "x+y/=" });
      if (state.importPages.length === 2) return route.fulfill({ status: 502, headers, json: { success: false, error: { message: "WhatsApp did not answer. Try again shortly." } } });
      return success({ configured: true, flows: [{ id: "111111", name: "First flow", status: "PUBLISHED" }, { id: "222222", name: "Later flow", status: "DRAFT" }], nextCursor: null });
    }
    if (pathname === `${formsPath}/import` && request.method() === "POST") {
      state.importedFlows.push(request.postDataJSON().metaFlowId);
      state.form = { ...state.form, id: "form-imported", name: "Later flow", status: "DRAFT", metaFlowId: null };
      return success({ form: state.form, skipped: ["Image", "City (options loaded from data)"] });
    }
    if (pathname === `${formsPath}/${state.form.id}/flow-json`) {
      state.previewMethods.push(request.method());
      const form: typeof state.form = request.method() === "POST" ? request.postDataJSON() : state.form;
      const screens = form.screens ?? [{ title: form.name, questions: form.questions }];
      return success({ screens: screens.map((screen) => ({ ...screen, fields: screen.questions.map(({ label }) => label) })) });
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
      if (state.form.screens) state.form.questions = state.form.screens.flatMap((screen) => screen.questions);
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

test("searches form templates and creates an editable Shopify draft", async ({ page, baseURL }) => {
  const state = await mockForms(page, baseURL!);
  await page.getByRole("button", { name: "Form library" }).click();
  const library = page.getByRole("region", { name: "Form template library" });
  await library.getByRole("button", { name: "Commerce", exact: true }).click();
  await expect(library.getByRole("button", { name: /Appointment request/i })).toHaveCount(0);
  await expect(library.getByRole("button", { name: /^Order enquiry/i })).toContainText("3 fields · 1 screen");
  const search = library.getByRole("searchbox");
  await search.fill("WooCommerce");
  await expect(library.getByRole("button", { name: /WooCommerce return request/i })).toBeVisible();
  await search.fill("Shiprocket");
  await expect(library.getByRole("button", { name: /Shiprocket delivery retry request/i })).toBeVisible();
  await search.fill("Shopify");
  await expect(library.getByRole("button", { name: /^Order enquiry/i })).toHaveCount(0);
  await library.getByRole("button", { name: /Shopify order enquiry/i }).click();
  await expect(page.getByRole("button", { name: "Save draft" })).toBeEnabled();
  expect(state.form).toMatchObject({ name: "Shopify order enquiry", status: "DRAFT", metaFlowId: null });
  expect(state.form.questions).toEqual(expect.arrayContaining([expect.objectContaining({ label: "Order number", required: true })]));
});

test("keeps the earlier Meta flows while retrying a page and imports an editable draft with omissions", async ({ page, baseURL }) => {
  if (!baseURL) throw new Error("The forms test requires a base URL.");
  const state = await mockForms(page, baseURL);
  await page.getByRole("button", { name: "Import from WhatsApp" }).click();
  const picker = page.getByRole("region", { name: "Import a flow from WhatsApp" });
  await expect(picker.getByText("First flow")).toBeVisible();
  await picker.getByRole("button", { name: "Load more flows" }).click();
  await expect(picker.getByRole("alert")).toHaveText("WhatsApp did not answer. Try again shortly.");
  await expect(picker.getByText("First flow")).toBeVisible();
  await picker.getByRole("button", { name: "Retry loading flows" }).click();
  await expect(picker.getByText("First flow")).toHaveCount(1);
  await expect(picker.getByRole("button", { name: "Load more flows" })).toHaveCount(0);
  await picker.getByRole("listitem").filter({ hasText: "Later flow" }).getByRole("button", { name: "Import", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Imported as a new draft" })).toContainText("Image; City (options loaded from data)");
  await expect(page.getByRole("button", { name: "Save draft" })).toBeEnabled();
  await expect(picker).toHaveCount(0);
  expect(state.importPages).toEqual([null, "x+y/=", "x+y/="]);
  expect(state.importedFlows).toEqual(["222222"]);
});

test("maps a form answer to a compatible contact field, persists the selection and can remove it", async ({ page, baseURL }) => {
  if (!baseURL) throw new Error("The forms test requires a base URL.");
  const state = await mockForms(page, baseURL);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  const openSettings = () => page.getByRole("group", { name: "Form editor view" }).getByRole("button", { name: "Settings", exact: true }).click();
  await openSettings();
  const settings = page.getByRole("region", { name: "Form settings" });
  const name = settings.getByRole("combobox", { name: "Your name" });
  const email = settings.getByRole("combobox", { name: "Email", exact: true });
  const date = settings.getByRole("combobox", { name: "Preferred date" });
  await expect(name.getByRole("option", { name: "Booking date (date)" })).toHaveCount(0);
  await expect(date.getByRole("option", { name: "Booking date (date)" })).toHaveCount(1);
  await name.selectOption("display");
  await expect(email.locator("option[value=display][disabled]")).toHaveCount(1);
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("Saved.", { exact: true })).toBeVisible();
  expect(state.form.questions[0].contactAttributeId).toBe("display");
  await page.getByRole("button", { name: "All forms", exact: false }).click();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await openSettings();
  await expect(name).toHaveValue("display");
  await page.getByRole("button", { name: "Build", exact: true }).click();
  await page.getByLabel("Field 1 type").selectOption("PASSWORD");
  await openSettings();
  await expect(name).toHaveCount(0);
  await expect(email.locator("option[value=display][disabled]")).toHaveCount(0);
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("Saved.", { exact: true })).toBeVisible();
  expect(state.form.questions[0].contactAttributeId).toBeUndefined();
});

test("reorders a draft by keyboard and native pointer drag, previews unsaved JSON, then saves the new order", async ({ page, baseURL }) => {
  if (!baseURL) throw new Error("The forms test requires a base URL.");
  await page.setViewportSize({ width: 1280, height: 1100 });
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

  const lastField = fields.nth(2);
  await lastField.scrollIntoViewIfNeeded();
  await fields.nth(0).getByTestId("form-field-drag-handle").dragTo(lastField, { targetPosition: { x: 16, y: 64 } });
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

test("builds multiple screens, previews their sequence, and preserves it through save and publish", async ({ page, baseURL }) => {
  if (!baseURL) throw new Error("The forms test requires a base URL.");
  const state = await mockForms(page, baseURL);
  await page.getByRole("button", { name: "Form library", exact: true }).click();
  await page.getByRole("button", { name: /Appointment request/ }).click();
  const screens = page.getByRole("region", { name: "Form screens" });
  const preview = page.getByRole("region", { name: "WhatsApp form preview" });
  await expect(screens.getByRole("button", { name: "1. Appointment details" })).toHaveAttribute("aria-pressed", "true");
  await preview.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByLabel("Field 1 label")).toHaveValue("Preferred date");
  await expect(preview.getByText("Request appointment")).toBeVisible();
  await preview.getByRole("button", { name: "Back" }).click();
  await expect(page.getByLabel("Field 1 label")).toHaveValue("Your name");

  await screens.getByRole("button", { name: "Add screen" }).click();
  await expect(page.getByLabel("Screen title")).toHaveValue("Screen 3");
  await screens.getByRole("button", { name: "Delete screen" }).click();
  await screens.getByRole("button", { name: "Move screen up" }).click();
  await page.getByLabel("Screen title").fill("Pick your slot");
  await page.getByLabel("Screen ID").fill("PICK_SLOT");
  await page.getByLabel("Button label").fill("Next step");
  await page.getByRole("button", { name: "Flow JSON" }).click();
  const previewJson = page.getByRole("region", { name: "Meta WhatsApp Flow JSON" });
  const json = JSON.parse(await previewJson.locator("pre").innerText());
  expect(json.screens.map(({ title }: { title: string }) => title)).toEqual(["Pick your slot", "Appointment details"]);
  expect(state.form.screens?.map(({ id }) => id)).toEqual(["APPOINTMENT", "VISIT_TIME"]);

  await page.getByRole("button", { name: "Build", exact: true }).click();
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("Saved.", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "All forms", exact: false }).click();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(screens.getByRole("button", { name: "1. Pick your slot" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel("Screen ID")).toHaveValue("PICK_SLOT");
  await preview.getByRole("button", { name: "Next step" }).click();
  await expect(page.getByLabel("Field 1 label")).toHaveValue("Your name");
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(page.getByText("Form published to WhatsApp.")).toBeVisible();
  await expect(screens.getByRole("button", { name: "Add screen" })).toHaveCount(0);
  await expect(page.getByLabel("Screen title")).toBeDisabled();
  await page.getByRole("button", { name: "Duplicate to edit" }).click();
  await expect(screens.getByRole("button", { name: "Add screen" })).toBeVisible();
  expect(state.form.screens?.map(({ id }) => id)).toEqual(["PICK_SLOT", "APPOINTMENT"]);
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
  await page.getByRole("dialog", { name: "New form" }).getByRole("button", { name: /^Blank form/ }).click();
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
