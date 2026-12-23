import { expect, test, type Page } from "@playwright/test";

const boardPath = "/api/v1/kanban/board";
const labelPath = "/api/v1/labels";
const billing = "cmtestbillinglabel001";
const refunds = "cmtestrefundslabel001";
const conversationId = "cmtestconversation001";

type Label = { id: string; name: string; color: string; parentId: string | null; description: string | null; usageCount: number };

async function fixture(page: Page, baseURL: string, restricted = false) {
  const origin = new URL(baseURL).origin;
  const labels: Label[] = [{ id: billing, name: "Billing", color: "#64748b", parentId: null, description: null, usageCount: 1 }];
  let conversationLabels = ["Billing", "Imported Jan"];
  const moves: unknown[] = [];
  const creations: unknown[] = [];
  await page.addInitScript(() => localStorage.setItem("nx_access", "label-fixture"));
  await page.route("**/*", async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (!url.pathname.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "GET, POST, PATCH, OPTIONS",
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const success = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (url.pathname === "/api/v1/auth/me") return success({
      user: { id: "operator", tenantId: "tenant", name: "Manager", email: "manager@example.test", role: "BUSINESS_ADMIN" },
      access: restricted ? { permissions: ["conversation:read"] } : null,
      features: { crm: true },
    });
    if (url.pathname === labelPath) {
      if (request.method() === "POST") {
        const input = request.postDataJSON();
        creations.push(input);
        const label = { ...input, id: refunds, usageCount: 0 };
        labels.push(label);
        return success(label);
      }
      return success(labels);
    }
    if (url.pathname === boardPath + "/" + conversationId) {
      moves.push(request.postDataJSON());
      conversationLabels = ["Payment refunds", "Imported Jan"];
      return success({ labels: conversationLabels });
    }
    if (url.pathname === boardPath) {
      const card = { id: conversationId, contactName: "Mira", agentName: null, lastMessageAt: null, labels: conversationLabels };
      return success([
        { id: "__unlabeled__", labelId: null, parentId: null, name: "Unlabeled", color: "#94a3b8", conversations: [] },
        ...labels.map(label => ({ ...label, id: label.name, labelId: label.id, conversations: conversationLabels.includes(label.name) ? [card] : [] })),
      ]);
    }
    return route.fulfill({ headers, status: 404, json: { success: false } });
  });
  return { moves, creations };
}

test("owners create a sublabel and move a chat to it from the mobile dropdown", async ({ page, baseURL }) => {
  const events = await fixture(page, baseURL!);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/kanban");
  const main = page.getByRole("main");
  await expect(main.getByRole("link", { name: "Inbox rules" })).toHaveAttribute("href", "/settings/automation");
  await main.getByRole("link", { name: "Add label", exact: true }).click();
  const newLabel = page.getByRole("form", { name: "New label" });
  await newLabel.getByRole("textbox", { name: "Label name" }).fill("Payment refunds");
  await newLabel.getByRole("combobox", { name: "Parent label" }).selectOption(billing);
  await newLabel.getByRole("button", { name: "Create label" }).click();
  const labels = page.getByRole("region", { name: "Workspace labels" });
  await expect(labels.getByRole("list", { name: "Billing label group" })).toContainText("Payment refunds");
  expect(events.creations).toEqual([{ name: "Payment refunds", color: "#64748b", parentId: billing }]);
  await labels.getByRole("button", { name: "Edit Billing", exact: true }).click();
  await expect(page.getByRole("form", { name: "Edit label" }).getByRole("combobox", { name: "Parent label" })).toBeDisabled();
  await page.getByRole("form", { name: "Edit label" }).getByRole("button", { name: "Cancel" }).click();
  await main.getByRole("link", { name: "Chats by label", exact: true }).click();

  const group = page.getByRole("group", { name: "Billing label group" });
  const parent = group.getByRole("region", { name: "Billing chats" });
  const child = group.getByRole("region", { name: "Payment refunds chats" });
  await expect(parent.getByRole("link", { name: "Open chat with Mira" })).toHaveAttribute("href", "/dashboard/inbox?conversation=" + conversationId);
  const move = parent.getByRole("combobox", { name: "Move chat with Mira from Billing" });
  await move.focus();
  await expect(move).toBeFocused();
  await move.selectOption(refunds);
  await expect(child.getByRole("link", { name: "Open chat with Mira" })).toBeVisible();
  await expect(child.getByRole("list", { name: "Chat labels" })).toContainText("Imported Jan");
  await expect(parent.getByRole("link", { name: "Open chat with Mira" })).toHaveCount(0);
  expect(events.moves).toEqual([{ fromLabelId: billing, toLabelId: refunds }]);
  await group.getByRole("link", { name: "Add sublabel under Billing" }).click();
  await expect(newLabel.getByRole("combobox", { name: "Parent label" })).toHaveValue(billing);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("read-only members can open an assigned chat without label mutations", async ({ page, baseURL }) => {
  const events = await fixture(page, baseURL!, true);
  await page.goto("/kanban");
  const main = page.getByRole("main");
  await expect(main.getByRole("link", { name: "Open chat with Mira" })).toBeVisible();
  await expect(main.getByRole("combobox", { name: /Move chat/ })).toHaveCount(0);
  await expect(main.getByRole("link", { name: "Add label", exact: true })).toHaveCount(0);
  expect(events.moves).toEqual([]);
});
