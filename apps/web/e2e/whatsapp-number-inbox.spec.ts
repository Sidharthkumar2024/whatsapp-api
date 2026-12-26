import { expect, test, type Locator, type Page } from "@playwright/test";
import { holdReplacementAccount } from "./fixtures/heldReplacementAccount";
import { expandSidebar, openInboxFilters } from "./helpers";

async function controlAppearance(control: Locator) {
  return control.evaluate(element => {
    const style = getComputedStyle(element);
    const normalize = (value: string) => { const probe = document.createElement("span"); probe.style.color = value; return probe.style.color; };
    const token = (name: string) => normalize(style.getPropertyValue(name).trim());
    const luminance = (color: string) => {
      const [r, g, b] = (color.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number).map(value => { const v = value / 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; });
      return .2126 * r + .7152 * g + .0722 * b;
    };
    const [low, high] = [luminance(style.color), luminance(style.backgroundColor)].sort((a, b) => a - b);
    return { background: style.backgroundColor, foreground: style.color, contrast: (high + .05) / (low + .05),
      surface: token("--nx-surface"), raised: token("--nx-surface-raised"), selected: token("--nx-control-selected"),
      hover: token("--nx-console-nav-hover"), text: token("--nx-text"), muted: token("--nx-muted"),
      outline: style.outlineStyle, outlineWidth: parseFloat(style.outlineWidth) };
  });
}

async function expectReadablePalette(control: Locator, background: "surface" | "raised" | "selected" | "hover", foreground?: "text" | "muted") {
  const palette = await controlAppearance(control);
  await expect(control).toHaveCSS("background-color", palette[background]);
  if (foreground) await expect(control).toHaveCSS("color", palette[foreground]);
  expect((await controlAppearance(control)).contrast).toBeGreaterThanOrEqual(4.5);
}

async function expectKeyboardFocus(control: Locator) {
  await control.focus(); await control.page().keyboard.press("Tab"); await control.page().keyboard.press("Shift+Tab");
  await expect(control).toBeFocused(); const appearance = await controlAppearance(control);
  expect(appearance.outline).not.toBe("none"); expect(appearance.outlineWidth).toBeGreaterThanOrEqual(2);
  expect(appearance.contrast).toBeGreaterThanOrEqual(4.5);
}

const number = {
  id: "ckv89xei00001siv2n7bfqwgg",
  phoneNumberId: "21002",
  displayPhoneNumber: "+1 202 555 0102",
  label: "Support line",
  wabaId: "10001",
  isPrimary: false,
  status: "ACTIVE",
  hasOwnToken: false,
};
const ticketsPath = "/api/v1/support-tickets";
const existingTicket = {
  id: "ticket-existing", subject: "Existing ticket", status: "OPEN", priority: "MEDIUM",
  lastRepliedAt: null, createdAt: "2026-11-09T12:00:00Z", updatedAt: "2026-11-09T12:00:00Z", _count: { messages: 1 },
};
const approvedTemplate = {
  id: "ckv89xei00003siv2n7bfqwgg", name: "appointment_reminder", language: "en_US", category: "UTILITY",
  bodyText: "Your appointment is tomorrow. Reply if you need to reschedule.",
};
const variableTemplate = {
  id: "ckv89xei00004siv2n7bfqwgg", name: "order_ready", language: "en_US", category: "UTILITY",
  bodyText: "Hi {{1}}, order {{2}} is ready. Thank you, {{1}}.",
  bodyParamsCount: 2,
  buttons: [{ type: "QUICK_REPLY", text: "Confirm pickup" }, { type: "QUICK_REPLY", text: "Ask for help" }],
};

type FixtureMessage = { id: string; content: string; status?: string; aiGenerated?: boolean; inboxHumanReply?: boolean | null; failureReason?: string; direction: "INBOUND" | "OUTBOUND"; createdAt: string };
type FixtureAssignee = { id: string; name: string };
const activeAgent = { id: "agent-active", name: "Active agent", status: "ACTIVE" };

function conversation(id: string, name: string, unreadCount?: number, lastInboundAt?: string | null) {
  return { id, unreadCount, lastInboundAt, contact: { id: `contact-${id}`, name, phoneNumber: "+12025550101" }, messages: [] as FixtureMessage[], agent: null as FixtureAssignee | null, channel: "WHATSAPP", chatbotPaused: false, chatbotPausedUntil: null as string | null };
}

async function mockInbox(page: Page, baseURL: string, role: "BUSINESS_ADMIN" | "TEAM_LEAD" | "AGENT" = "BUSINESS_ADMIN", lastInboundAt?: string | null, realtime = false) {
  const queries: URLSearchParams[] = [];
  const ticketWrites: Array<{ subject: string; initialMessage: string; priority: string }> = [];
  let numberDeleteAttempts = 0;
  const markedRead: string[] = [];
  const markedUnread: string[] = [];
  const bulkReads: unknown[] = [];
  const onboardingReads: string[] = [];
  let onboardingComplete = false;
  const sends: unknown[] = [];
  const locations: unknown[] = [];
  const audioSends: unknown[] = [];
  const socialSends: unknown[] = [];
  const audioUploads: Array<{ type?: string; size?: number }> = [];
  const quickReplySends: unknown[] = [];
  const templateSends: unknown[] = [];
  const formSends: unknown[] = [];
  const assignments: unknown[] = [];
  const reactions: unknown[] = [];
  const chatbotPauses: unknown[] = [];
  let completeTemplateSend: () => void = () => {};
  const templateSend = new Promise<void>((resolve) => { completeTemplateSend = resolve; });
  const numberConvo = conversation("number", "Support line contact", 2, lastInboundAt);
  const socialConvos = [
    { ...conversation("instagram-thread", "Instagram customer", 1, lastInboundAt), channel: "INSTAGRAM" },
    { ...conversation("facebook-thread", "Messenger customer", 1, lastInboundAt), channel: "FACEBOOK" },
    { ...conversation("website-thread", "Website visitor", 1, lastInboundAt), channel: "WEBCHAT" },
  ];
  const assignedConvo = conversation("assigned", "Assigned contact", 1, lastInboundAt);
  const resolvedConvo = conversation("resolved", "Resolved contact", 0, lastInboundAt);
  resolvedConvo.contact.phoneNumber = "+12025550103";
  const openedConvo = role === "AGENT" ? assignedConvo : numberConvo;
  const origin = new URL(baseURL).origin;
  let emitStatus = () => {};
  await page.addInitScript(() => localStorage.setItem("nx_access", "mock-inbox-access"));
  await page.routeWebSocket((url) => url.pathname.startsWith("/realtime"), (socket) => {
    if (!realtime) {
      socket.close();
      return;
    }
    socket.onMessage((packet) => {
      if (typeof packet !== "string" || !packet.startsWith("40")) return;
      socket.send('40{"sid":"mock-inbox"}');
      emitStatus = () => socket.send(`42${JSON.stringify(["message:status", { conversationId: openedConvo.id }])}`);
    });
    socket.send('0{"sid":"mock-engine","upgrades":[],"pingInterval":25000,"pingTimeout":20000,"maxPayload":1000000}');
  });
  await page.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (!url.pathname.startsWith("/api/v1/")) {
      if (url.origin === origin && !url.pathname.startsWith("/realtime")) await route.continue();
      else await route.abort();
      return;
    }

    const headers = {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const success = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    const missing = (message: string) => route.fulfill({ headers, status: 404, json: { success: false, error: { code: "NOT_FOUND", message } } });

    const socialPause = socialConvos.find(chat => url.pathname === `/api/v1/conversations/${chat.id}/chatbot-pause`);
    if (socialPause && request.method() === "PATCH") {
      const update = request.postDataJSON();
      chatbotPauses.push({ conversationId: socialPause.id, ...update });
      socialPause.chatbotPaused = update.paused;
      socialPause.chatbotPausedUntil = update.forMinutes ? new Date(Date.now() + update.forMinutes * 60_000).toISOString() : null;
      return success({ id: socialPause.id, chatbotPaused: socialPause.chatbotPaused, chatbotPausedUntil: socialPause.chatbotPausedUntil });
    }

    switch (url.pathname) {
      case "/api/v1/auth/me":
        return success({ user: { id: "operator", tenantId: "fixture", email: "operator@example.test", name: "Operator", role } });
      case "/api/v1/onboarding/status":
        onboardingReads.push(role);
        return success({
          steps: [{ key: "connect_whatsapp", title: "Connect WhatsApp", description: "Save your WhatsApp number.", done: onboardingComplete, ctaHref: "/whatsapp-settings", ctaLabel: "Connect now" }],
          completedSteps: Number(onboardingComplete), totalSteps: 1, completed: onboardingComplete,
        });
      case "/api/v1/analytics/summary":
        return success({ scope: "tenant", totals: { activeConversations: 2, contacts: 5, messagesMonth: 0 }, planQuotas: {
          contacts: { used: 5, limit: 50 }, campaigns: { used: 0, limit: 5 }, agentSeats: { used: 1, limit: 2 },
        } });
      case "/api/v1/whatsapp/config":
        return success({ wabaId: null, phoneNumberId: null, hasAccessToken: false });
      case "/api/v1/whatsapp/embedded-signup/config":
        return success(null);
      case "/api/v1/whatsapp/numbers":
        return success([number]);
      case "/api/v1/whatsapp/numbers/capacity":
        return success({ limit: 3, used: 1 });
      case `/api/v1/whatsapp/numbers/${number.id}`:
        if (request.method() === "DELETE") {
          numberDeleteAttempts += 1;
          return route.fulfill({ headers, status: 409, json: { success: false, error: {
            code: "CONFLICT",
            message: "This number has conversation history. Disable it to keep its conversations tied to the original sender.",
          } } });
        }
        return missing("Outside this fixture.");
      case `/api/v1/whatsapp/numbers/${number.id}/health`:
        return success({ status: "unavailable", reason: "meta_unavailable", checkedAt: "2026-11-09T12:00:00Z", rawGraphPayload: "mock-raw-graph-debug" });
      case ticketsPath:
        if (request.method() === "POST") {
          ticketWrites.push(request.postDataJSON());
          return success({ id: "ticket-new" });
        }
        return success([existingTicket]);
      case `${ticketsPath}/ticket-new`:
        return success({ ...existingTicket, id: "ticket-new", subject: ticketWrites[0]?.subject, messages: [] });
      case "/api/v1/conversations": {
        const query = url.searchParams;
        queries.push(query);
        const target = query.get("wabaNumberId");
        const channel = query.get("channel");
        const assignee = query.get("assignedAgentId");
        const filtered = <T extends ReturnType<typeof conversation>>(chats: T[]) => chats.filter(chat => {
          if (query.get("unreadOnly") === "true" && (chat.unreadCount ?? 0) === 0) return false;
          const search = query.get("search")?.trim().toLowerCase();
          if (!search) return true;
          const phoneSearch = /^[+\d\s().-]+$/.test(search) ? search.replace(/\D/g, "") : search;
          return chat.contact.name.toLowerCase().includes(search) || chat.contact.phoneNumber.includes(phoneSearch)
            || chat.messages.some(message => message.content.toLowerCase().includes(search));
        });
        if (channel && channel !== "WHATSAPP") return success(filtered(socialConvos.filter(item => item.channel === channel)));
        if (target && target !== number.id) return missing("WhatsApp number not found.");
        if (assignee) return success(filtered(assignee === activeAgent.id ? [{ ...numberConvo, agent: activeAgent }] : []));
        if (target) return success(filtered([numberConvo, resolvedConvo]));
        if (query.get("assignedToMe") === "true") return success(filtered([assignedConvo]));
        return success(filtered([conversation("all", "Other line contact")]));
      }
      case "/api/v1/conversations/instagram-thread":
      case "/api/v1/conversations/facebook-thread":
      case "/api/v1/conversations/website-thread":
        return success(socialConvos.find(item => url.pathname.endsWith(item.id)));
      case `/api/v1/conversations/${openedConvo.id}`:
        return success(openedConvo);
      case "/api/v1/conversations/resolved":
        return role === "AGENT" ? missing("Conversation not found.") : success(resolvedConvo);
      case `/api/v1/conversations/${openedConvo.id}/notes`:
      case "/api/v1/conversations/resolved/notes":
        return success([]);
      case `/api/v1/conversations/${openedConvo.id}/customer-activity`:
        return success({ orders: [], appointments: [], deals: [] });
      case `/api/v1/conversations/${openedConvo.id}/react`:
        reactions.push(request.postDataJSON());
        return success({});
      case `/api/v1/conversations/${openedConvo.id}/chatbot-pause`: {
        const update = request.postDataJSON();
        chatbotPauses.push(update);
        openedConvo.chatbotPaused = update.paused;
        openedConvo.chatbotPausedUntil = update.forMinutes ? new Date(Date.now() + update.forMinutes * 60_000).toISOString() : null;
        return success({ id: openedConvo.id, chatbotPaused: openedConvo.chatbotPaused, chatbotPausedUntil: openedConvo.chatbotPausedUntil });
      }
      case "/api/v1/teams/members":
        return success({ members: [activeAgent, { id: "agent-pending", name: "Pending agent", status: "PENDING_EMAIL_VERIFICATION" }] });
      case `/api/v1/conversations/${openedConvo.id}/assign`: {
        const assignment = request.postDataJSON();
        assignments.push(assignment);
        openedConvo.agent = assignment.agentId === activeAgent.id ? activeAgent : null;
        return success({ id: openedConvo.id, agentId: assignment.agentId });
      }
      case `/api/v1/conversations/${openedConvo.id}/published-forms`:
        return success([{ id: "form-feedback", name: "Service feedback" }]);
      case `/api/v1/conversations/${openedConvo.id}/send-form`:
        formSends.push(request.postDataJSON());
        return success({ id: "form-sent" });
      case `/api/v1/conversations/${openedConvo.id}/messages`:
        sends.push(request.postDataJSON());
        return success({ messageId: "sent" });
      case `/api/v1/conversations/${openedConvo.id}/location`:
      case "/api/v1/conversations/resolved/location":
        locations.push(request.postDataJSON());
        return success({ message: { id: "location-sent" } });
      case "/api/v1/media/upload": {
        const type = request.headers()["content-type"];
        audioUploads.push({ type, size: request.postDataBuffer()?.length });
        return success({ url: type?.startsWith("image/") ? "https://example.test/uploaded-image.png" : "https://example.test/recorded-audio.m4a", mimeType: type });
      }
      case "/api/v1/conversations/instagram-thread/reply":
      case "/api/v1/conversations/facebook-thread/reply":
        socialSends.push(request.postDataJSON());
        return success({ message: { id: "social-message-sent" } });
      case `/api/v1/conversations/${openedConvo.id}/approved-templates`:
        return success(role === "AGENT" ? [approvedTemplate, variableTemplate] : []);
      case `/api/v1/conversations/${openedConvo.id}/reply`: {
        const reply = request.postDataJSON();
        if (reply.mediaType === "audio") {
          audioSends.push(reply);
          return success({ message: { id: "audio-sent" } });
        }
        templateSends.push(reply);
        await templateSend;
        return success({ message: { id: "template-sent" } });
      }
      case "/api/v1/canned-replies":
        return success([
          { id: "reply-1", shortcut: "/hours", title: "Business hours", body: "We are open from 9 am to 5 pm." },
          { id: "reply-2", shortcut: "/location", title: "Store location", body: "The shop is on Main Street." },
          { id: "reply-3", shortcut: "/welcome", title: "Welcome sequence", body: "First in saved order.", additionalMessages: ["Third in original order.", "Second in original order."] },
          { id: "reply-personal", shortcut: "/personal", title: "Personal greeting", body: "Hi {{first_name}}. {{name}} at {{phone}}, this is {{agent_name}}. {{custom}}" },
          { id: "reply-personal-sequence", shortcut: "/personal-sequence", title: "Personal sequence", body: "Hi {{name}}.", additionalMessages: ["We will call {{phone}}. — {{agent_name}}"] },
          { id: "reply-rich", shortcut: "/photo", title: "Menu photo", body: "Menu for {{first_name}}", mode: "EDIT", steps: [{ type: "image", caption: "Menu for {{first_name}}", url: "https://example.test/menu.png" }] },
        ]);
      case "/api/v1/canned-replies/reply-rich/send":
        quickReplySends.push(request.postDataJSON());
        return success({ sent: 1, total: 1, error: null });
      case `/api/v1/conversations/${openedConvo.id}/read`: {
        const count = openedConvo.unreadCount;
        openedConvo.unreadCount = 0;
        markedRead.push(openedConvo.id);
        return success({ conversationId: openedConvo.id, markedRead: count });
      }
      case `/api/v1/conversations/${openedConvo.id}/unread`:
        openedConvo.unreadCount = 1;
        markedUnread.push(openedConvo.id);
        return success({ conversationId: openedConvo.id });
      case "/api/v1/conversations/read-all": {
        bulkReads.push(request.postDataJSON());
        const count = numberConvo.unreadCount;
        numberConvo.unreadCount = 0;
        return success({ markedRead: count });
      }
      default:
        return missing("Outside this fixture.");
    }
  });
  return { queries, ticketWrites, markedRead, markedUnread, bulkReads, sends, locations, audioSends, audioUploads, socialSends, quickReplySends, openedConvo, socialConvos, templateSends, formSends, assignments, reactions, chatbotPauses, completeTemplateSend, publishStatus: () => emitStatus(), onboardingReads, completeOnboarding: () => { onboardingComplete = true; }, numberDeleteAttempts: () => numberDeleteAttempts };
}

test("Inbox AI draft preserves edits and requires an explicit append without sending", async ({ page, baseURL }) => {
  const data = await mockInbox(page, baseURL!, "BUSINESS_ADMIN", new Date().toISOString());
  let finish = () => {};
  const gate = new Promise<void>(resolve => { finish = resolve; });
  const calls: string[] = [];
  await page.route("**/api/v1/conversations/*/ai-reply-suggest", async route => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: { "Access-Control-Allow-Origin": new URL(baseURL!).origin, "Access-Control-Allow-Headers": "Authorization, Content-Type" } });
    calls.push(new URL(route.request().url()).pathname);
    await gate;
    await route.fulfill({ headers: { "Access-Control-Allow-Origin": new URL(baseURL!).origin }, json: { success: true, data: [{ id: "ai-1", text: "Suggested reply" }] } });
  });
  await page.goto(`/inbox?number=${number.id}`, { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: /Support line contact/ }).click();
  const composer = page.getByRole("textbox", { name: "Message", exact: true });
  await composer.fill("Original reply");
  const generate = page.getByRole("button", { name: "Draft a reply with AI", exact: true });
  await generate.click();
  await expect(generate).toBeDisabled();
  await composer.fill("Keep my latest edits");
  finish();
  const preview = page.getByRole("region", { name: "AI reply draft", exact: true });
  await expect(preview).toContainText("Suggested reply");
  await expect(composer).toHaveValue("Keep my latest edits");
  await preview.getByRole("button", { name: "Append AI draft", exact: true }).click();
  await expect(composer).toHaveValue("Keep my latest edits\n\nSuggested reply");
  await expect(composer).toBeFocused();
  await expect(preview).toHaveCount(0);
  expect(calls).toEqual(["/api/v1/conversations/number/ai-reply-suggest"]);
  expect(data.sends).toEqual([]);
});

test("Inbox AI failure and empty result are accessible and retryable without replacing a draft", async ({ page, baseURL }) => {
  const data = await mockInbox(page, baseURL!, "BUSINESS_ADMIN", new Date().toISOString());
  let calls = 0;
  await page.route("**/api/v1/conversations/*/ai-reply-suggest", async route => {
    const headers = { "Access-Control-Allow-Origin": new URL(baseURL!).origin, "Access-Control-Allow-Headers": "Authorization, Content-Type" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    calls++;
    await route.fulfill(calls === 1 ? { status: 503, headers, json: { success: false, error: { message: "AI is temporarily unavailable" } } } : { headers, json: { success: true, data: calls === 2 ? [] : [{ id: "ai-retry", text: "Reviewed suggestion" }] } });
  });
  await page.goto(`/inbox?number=${number.id}`, { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: /Support line contact/ }).click();
  const composer = page.getByRole("textbox", { name: "Message", exact: true });
  await composer.fill("Human reply");
  await page.getByRole("button", { name: "Draft a reply with AI", exact: true }).click();
  const error = page.getByRole("region", { name: "AI reply unavailable", exact: true });
  await expect(error.getByRole("alert")).toHaveText("AI is temporarily unavailable");
  await error.getByRole("button", { name: "Retry AI draft", exact: true }).click();
  await expect(error.getByRole("alert")).toHaveText("AI did not return a reply. Try again.");
  await error.getByRole("button", { name: "Retry AI draft", exact: true }).click();
  await expect(page.getByRole("region", { name: "AI reply draft", exact: true })).toContainText("Reviewed suggestion");
  await expect(composer).toHaveValue("Human reply");
  await page.getByRole("button", { name: "Dismiss AI draft", exact: true }).click();
  await expect(page.getByRole("region", { name: "AI reply draft", exact: true })).toHaveCount(0);
  expect(calls).toBe(3);
  expect(data.sends).toEqual([]);
});

test("Inbox ignores a late AI response after switching chats and keeps the new request active", async ({ page, baseURL }) => {
  const data = await mockInbox(page, baseURL!, "BUSINESS_ADMIN", new Date().toISOString());
  const pending = new Map<string, () => void>();
  await page.route("**/api/v1/conversations/*/ai-reply-suggest", async route => {
    const headers = { "Access-Control-Allow-Origin": new URL(baseURL!).origin, "Access-Control-Allow-Headers": "Authorization, Content-Type" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const id = new URL(route.request().url()).pathname.split("/").at(-2)!;
    await new Promise<void>(resolve => pending.set(id, resolve));
    await route.fulfill({ headers, json: { success: true, data: [{ id: `ai-${id}`, text: `AI draft for ${id}` }] } }).catch(() => undefined);
  });
  await page.goto(`/inbox?number=${number.id}`, { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: /Support line contact/ }).click();
  const generate = page.getByRole("button", { name: "Draft a reply with AI", exact: true });
  await generate.click();
  await expect.poll(() => pending.has("number")).toBe(true);
  await page.getByRole("button", { name: /Resolved contact/ }).click();
  await expect(generate).toBeEnabled();
  await generate.click();
  await expect.poll(() => pending.has("resolved")).toBe(true);
  pending.get("number")!();
  await expect(generate).toBeDisabled();
  await expect(page.getByRole("region", { name: "AI reply draft", exact: true })).toHaveCount(0);
  pending.get("resolved")!();
  const preview = page.getByRole("region", { name: "AI reply draft", exact: true });
  await expect(preview).toContainText("AI draft for resolved");
  await expect(preview).not.toContainText("AI draft for number");
  await preview.getByRole("button", { name: "Insert AI draft", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Message", exact: true })).toHaveValue("AI draft for resolved");
  expect(data.sends).toEqual([]);
});

test("Inbox discards an AI response when the browser account changes", async ({ page, baseURL }) => {
  const data = await mockInbox(page, baseURL!, "BUSINESS_ADMIN", new Date().toISOString());
  let finish = () => {};
  const gate = new Promise<void>(resolve => { finish = resolve; });
  let requested = false;
  let finished = false;
  await page.route("**/api/v1/conversations/*/ai-reply-suggest", async route => {
    const headers = { "Access-Control-Allow-Origin": new URL(baseURL!).origin, "Access-Control-Allow-Headers": "Authorization, Content-Type" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    requested = true;
    await gate;
    await route.fulfill({ headers, json: { success: true, data: [{ id: "old-account", text: "Old account draft" }] } }).catch(() => undefined);
    finished = true;
  });
  const replacement = await holdReplacementAccount(page, baseURL!);
  await page.goto(`/inbox?number=${number.id}`, { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: /Support line contact/ }).click();
  const composer = page.getByRole("textbox", { name: "Message", exact: true });
  await composer.fill("Keep this reply");
  await page.getByRole("button", { name: "Draft a reply with AI", exact: true }).click();
  await expect.poll(() => requested).toBe(true);
  await page.evaluate(token => { localStorage.setItem("nx_access", token); window.dispatchEvent(new Event("nexaflow:auth-token-changed")); }, replacement.token);
  await expect.poll(() => replacement.state.identityReads).toBeGreaterThanOrEqual(1);
  finish();
  await expect.poll(() => finished).toBe(true);
  await expect(page.getByRole("button", { name: "Draft a reply with AI", exact: true })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "AI reply draft", exact: true })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "AI reply unavailable", exact: true })).toHaveCount(0);
  await expect(composer).toHaveCount(0);
  await expect(page.getByText("Old account draft", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Support line contact/ })).toHaveCount(0);
  expect(replacement.state.resourceRequests).toEqual([]);
  expect(data.sends).toEqual([]);
});

test("Inbox reaction and timed chatbot pause use the open thread", async ({ page, baseURL }) => {
  const now = new Date().toISOString();
  const { openedConvo, reactions, chatbotPauses } = await mockInbox(page, baseURL!, "BUSINESS_ADMIN", now);
  openedConvo.messages.push({ id: "latest-inbound", content: "Please check my order", direction: "INBOUND", createdAt: now });
  await page.goto(`/inbox?number=${number.id}`);
  await page.getByRole("button", { name: /Support line contact/ }).click();
  await page.getByText("Please check my order", { exact: true }).last().hover();
  await page.getByRole("button", { name: "React", exact: true }).click();
  await page.getByRole("button", { name: "👍", exact: true }).click();
  await expect.poll(() => reactions).toEqual([{ messageId: "latest-inbound", emoji: "👍" }]);

  await page.getByRole("button", { name: "Contact details", exact: true }).click();
  await page.getByRole("button", { name: "Pause bot 2 h", exact: true }).click();
  await page.getByRole("button", { name: /Resume chatbot/ }).click();
  await expect(page.getByRole("button", { name: "Pause bot 2 h", exact: true })).toBeEnabled();
  expect(chatbotPauses).toEqual([{ paused: true, forMinutes: 120 }, { paused: false }]);
});

for (const [channel, name, conversationId] of [
  ["INSTAGRAM", "Instagram customer", "instagram-thread"],
  ["FACEBOOK", "Messenger customer", "facebook-thread"],
  ["WEBCHAT", "Website visitor", "website-thread"],
] as const) {
  test(`${channel} AI pause and resume target the selected native thread`, async ({ page, baseURL }) => {
    const { chatbotPauses } = await mockInbox(page, baseURL!, "BUSINESS_ADMIN", new Date().toISOString());
    await page.goto(`/inbox?channel=${channel}`, { waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: new RegExp(name) }).click();
    await page.getByRole("button", { name: "Contact details", exact: true }).click();
    const pause = page.getByRole("button", { name: "Pause bot 2 h", exact: true });
    await expect(pause).toHaveAttribute("title", "Pause AI auto-replies for 2 hours, then resume on their own.");
    await pause.click();
    await page.getByRole("button", { name: /Resume chatbot/ }).click();
    await expect(pause).toBeEnabled();
    expect(chatbotPauses).toEqual([{ conversationId, paused: true, forMinutes: 120 }, { conversationId, paused: false }]);
    await expect(page.getByRole("button", { name: "Send form", exact: true })).toHaveCount(0);
  });
}

for (const theme of ["light", "dark"] as const) {
  for (const automation of ["AI", "visual flow"] as const) {
  test(`uncertain native ${automation} delivery shows a readable provider-check warning in ${theme}`, async ({ page, baseURL }) => {
    const now = new Date().toISOString();
    const { socialConvos, socialSends } = await mockInbox(page, baseURL!, "BUSINESS_ADMIN", now);
    socialConvos[0].messages.push({ id: "uncertain-native-reply", content: "Please let our team check this.", direction: "OUTBOUND", status: "FAILED", aiGenerated: automation === "AI", inboxHumanReply: false,
      failureReason: "Internal provider details should not be shown", createdAt: now });
    await page.addInitScript(value => localStorage.setItem("nx-theme", value), theme);
    await page.goto("/inbox?channel=INSTAGRAM", { waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: /Instagram customer/ }).click();
    const warning = page.getByRole("alert").filter({ hasText: "Automatic delivery is unconfirmed." });
    await expect(warning).toContainText("Check the conversation in the connected channel before sending again.");
    await expect(page.getByRole("img", { name: "Delivery unconfirmed", exact: true })).toBeVisible();
    await expect(page.getByText("Internal provider details should not be shown", { exact: true })).toHaveCount(0);
    expect((await controlAppearance(warning)).contrast).toBeGreaterThanOrEqual(4.5);
    expect(socialSends).toEqual([]);
  });
  }
}

test("Number health refresh skips disabled numbers and the number detail keeps the link scoped", async ({ page, context, baseURL }) => {
  await mockInbox(page, baseURL!);
  const origin = new URL(baseURL!).origin;
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin });
  const alternate = { ...number, id: "number-sales", label: "Sales line", phoneNumberId: "21003" };
  const disabled = { ...number, id: "number-old", label: "Old line", status: "DISABLED" };
  const checked: string[] = [];
  let numberLoads = 0;
  let overviewLoads = 0;
  await page.route(/\/api\/v1\/whatsapp\/numbers(?:\/[^/?]+\/(?:health|overview|link))?(?:\?.*)?$/, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const response = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    const unavailable = () => route.fulfill({ status: 503, headers, json: { success: false, error: { message: "Temporarily unavailable." } } });
    if (url.pathname.endsWith("/numbers")) return ++numberLoads === 1 ? unavailable() : response([number, alternate, disabled]);
    const [, id, action] = url.pathname.match(/\/numbers\/([^/]+)\/([^/]+)$/) ?? [];
    const live = { status: "available", qualityRating: "RED", messagingLimit: "TIER_1K", verificationStatus: "VERIFIED", phoneStatus: "CONNECTED", throughput: "STANDARD", businessPortfolioId: "31001", checkedAt: "2026-11-13T09:00:00Z", entities: [{ type: "WABA", messagingStatus: "LIMITED" }] };
    if (action === "health") {
      checked.push(id);
      return response(id === number.id ? live : { status: "unavailable" });
    }
    if (action === "overview") return ++overviewLoads === 1 ? unavailable() : response({
      number: { ...number, createdAt: "2026-11-13T06:00:00Z" }, health: live, events: [],
      last30Days: { sent: 1, failed: 0, openChats: 1 }, lastIncomingMessageAt: "2026-11-13T08:00:00Z", businessVerification: "PENDING",
    });
    const message = url.searchParams.get("message");
    return response({ url: `https://wa.me/12025550102${message ? `?text=${encodeURIComponent(message)}` : ""}`, svg: '<svg xmlns="http://www.w3.org/2000/svg"/>' });
  });
  await page.goto("/whatsapp-numbers");
  await page.getByRole("button", { name: "Retry loading numbers" }).click();
  await page.getByRole("button", { name: "Show them", exact: true }).click();
  await expect(page.getByRole("link", { name: "Old line", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Sales line", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Show all", exact: true }).click();
  await expect(page.getByRole("link", { name: "Sales line", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Refresh from Meta" }).click();
  await expect(page.getByText("Checked 1 of 2 active numbers. Health unavailable for 1.")).toBeVisible();
  expect(checked.sort()).toEqual([number.id, alternate.id].sort());
  await expect(page.getByRole("listitem").filter({ hasText: "Sales line" })).toContainText("Live health unavailable");
  const supportCard = page.getByRole("listitem").filter({ hasText: "Support line" });
  await supportCard.getByLabel("More actions for Support line").click();
  await supportCard.getByRole("link", { name: "Open this number", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/whatsapp-numbers/${number.id}$`));
  await page.getByRole("button", { name: "Retry loading number" }).click();
  await expect(page.getByText("Verified", { exact: true })).toBeVisible();
  const accountStatus = page.getByRole("region", { name: "Meta account status" });
  await expect(accountStatus.getByText("Pending", { exact: true })).toBeVisible();
  await expect(accountStatus.getByText("Limited", { exact: true })).toBeVisible();
  await expect(page.getByText("Standard · Connected", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Copy Business portfolio ID" }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("31001");
  await page.getByRole("button", { name: "Manage PIN", exact: true }).click();
  const pin = page.getByRole("dialog", { name: "Two-step verification (PIN)" });
  await expect(pin.getByText("Open WhatsApp Manager and select Phone numbers.")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(pin).toBeHidden();
  await expect(page.getByRole("main").getByRole("link", { name: "Inbox", exact: true })).toHaveAttribute("href", `/inbox?number=${number.id}`);
  await page.route("**/api/v1/whatsapp/numbers/*/calling", async route => {
    const request = route.request();
    const enabled = request.method() === "PUT" && request.postDataJSON().enabled === true;
    await route.fulfill({ json: { success: true, data: { enabled } } });
  });
  await page.getByRole("tab", { name: "Calling Beta" }).click();
  await page.getByRole("button", { name: "Check calling status" }).click();
  await page.getByRole("button", { name: "Enable calling", exact: true }).click();
  await expect(page.getByRole("button", { name: "Disable calling", exact: true })).toBeVisible();
  await page.getByRole("tab", { name: "Connection" }).click();
  await expect(page.getByText("Last incoming message", { exact: true })).toBeVisible();
  await expect(page.getByText("No incoming message recorded for this number")).toHaveCount(0);
  await page.getByRole("tab", { name: "QR & links" }).click();
  await page.getByPlaceholder("Hi! I'd like to know more").fill("Order help");
  await expect(page.getByRole("link", { name: "Open link" })).toHaveAttribute("href", "https://wa.me/12025550102?text=Order%20help");
  await expect(page.getByRole("img", { name: "WhatsApp QR code" })).toBeVisible();
  await page.getByRole("button", { name: "Copy link" }).click();
  await expect(page.getByText("Link copied.")).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("https://wa.me/12025550102?text=Order%20help");
});

test("Mark as unread closes the chat and opening it again clears the unread badge", async ({ page, baseURL }) => {
  const { markedRead, markedUnread } = await mockInbox(page, baseURL!, "BUSINESS_ADMIN", new Date().toISOString());
  await page.goto(`/inbox?number=${number.id}`);
  const chat = page.getByRole("button", { name: /Support line contact/ });
  await chat.click();
  const markUnread = page.getByRole("button", { name: "Mark as unread", exact: true });
  await expect(markUnread).toBeEnabled();
  await markUnread.click();
  await expect(page.getByText("Chat marked as unread.")).toBeVisible();
  await expect(chat).toHaveAccessibleName(/Support line contact.*1 unread message/);
  await expect(chat).not.toHaveAttribute("aria-current", "true");
  expect(markedUnread).toEqual(["number"]);

  await chat.click();
  await expect(chat).not.toHaveAccessibleName(/unread messages?/);
  expect(markedRead).toEqual(["number", "number"]);
});

test("Older Inbox messages can be retried and stay in their own conversation", async ({ page, baseURL }) => {
  const { openedConvo } = await mockInbox(page, baseURL!);
  const message = (id: string, content: string, createdAt: string) => ({ id, content, direction: "INBOUND", createdAt });
  let requested = 0;
  let latest = [message("recent", "Most recent message", "2026-11-13T06:00:00Z")];
  const origin = new URL(baseURL!).origin;
  const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type" };
  await page.route(`**/api/v1/conversations/${openedConvo.id}`, (route) => route.fulfill({ headers, json: { success: true, data: {
    ...openedConvo, messages: latest, olderMessagesCursor: "page-cursor",
  } } }));
  await page.route(`**/api/v1/conversations/${openedConvo.id}/messages?before=page-cursor`, (route) => {
    if (++requested === 1) return route.fulfill({ status: 503, headers, json: { success: false } });
    return route.fulfill({ headers, json: { success: true, data: {
      messages: [message("older", "First recorded message", "2026-11-11T06:00:00Z")],
      olderMessagesCursor: null,
    } } });
  });
  await page.goto(`/inbox?number=${number.id}`);
  await page.getByRole("button", { name: /Support line contact/ }).click();
  await expect(page.getByText("Most recent message", { exact: true })).toBeVisible();
  const loadOlder = page.getByRole("button", { name: "Load older messages" });
  await loadOlder.click();
  await expect(page.getByText("Could not load older messages. Try again.")).toBeVisible();
  await loadOlder.click();
  await expect(page.getByText("First recorded message", { exact: true })).toBeVisible();
  await expect(loadOlder).toHaveCount(0);
  latest = [message("new", "Another incoming message", "2026-11-13T06:01:00Z")];
  await page.getByRole("button", { name: /Resolved contact/ }).click();
  await expect(page.getByText("First recorded message", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: /Support line contact/ }).click();
  await expect(page.getByText("Another incoming message", { exact: true })).toBeVisible();
  await expect(loadOlder).toBeVisible();
  expect(requested).toBe(2);
});

test("Mark all as read confirms and updates only the selected number", async ({ page, baseURL }) => {
  const { bulkReads } = await mockInbox(page, baseURL!);
  await page.goto(`/inbox?number=${number.id}`);
  await expect(page.getByText("Support line contact")).toBeVisible();
  await page.getByRole("button", { name: "Unread", exact: true }).click();
  const mark = page.getByRole("button", { name: "Mark all as read" });
  page.once("dialog", (dialog) => dialog.dismiss());
  await openInboxFilters(page);
  await mark.click();
  expect(bulkReads).toEqual([]);
  page.once("dialog", (dialog) => dialog.accept());
  await mark.click();
  await expect(page.getByText("Marked 2 messages as read.")).toBeVisible();
  await expect(page.getByText("No unread chats in this view.")).toBeVisible();
  expect(bulkReads).toEqual([{ wabaNumberId: number.id }]);
});

test("Home prioritizes the owner’s setup action, then Inbox after setup", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { completeOnboarding } = await mockInbox(page, baseURL!);
  let setupCompleted = false;
  await page.route("**/api/v1/whatsapp/numbers", (route) => route.fulfill({
    headers: {
      "Access-Control-Allow-Origin": new URL(baseURL!).origin,
      "Access-Control-Allow-Headers": "Authorization",
    },
    ...(route.request().method() === "OPTIONS" ? { status: 204 } : {
      json: { success: true, data: setupCompleted ? [{ ...number, isPrimary: true, hasOwnToken: true }] : [] },
    }),
  }));
  await page.goto("/dashboard");
  const home = page.getByRole("main");
  const connection = home.getByRole("region", { name: "Connect WhatsApp Business" });
  await expect(connection.getByRole("link", { name: "Connect now" })).toHaveAttribute("href", "/whatsapp-settings#number-setup-options");
  await expect(home.getByRole("link", { name: "Open inbox" })).toHaveAttribute("href", "/inbox");
  await expect(home.getByText("0 of 1 steps complete")).toBeVisible();
  await expect(home.getByRole("region", { name: "Daily tools" }).getByRole("link", { name: /Templates/ })).toHaveAttribute("href", "/templates");
  await expect(home.getByRole("region", { name: "Wallet and plan" }).getByRole("link", { name: "Add credits" })).toHaveAttribute("href", "/dashboard/wallet");
  await expect(home.getByRole("navigation", { name: "Account resources" })).toHaveCount(0);
  await page.getByRole("button", { name: "Open menu" }).click();
  const navigation = page.getByRole("navigation", { name: "Portal navigation" });
  await expandSidebar(page);
  await expect(navigation.getByRole("link", { name: "Billing", exact: true })).toHaveAttribute("href", "/dashboard/billing");
  await expect(navigation.getByRole("link", { name: "Product marketplace", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Close menu", exact: true }).click();

  await home.getByText("Plan usage and sending limits").click();
  await expect(home.getByText(/5\s*\/\s*50/)).toBeVisible();
  completeOnboarding();
  setupCompleted = true;
  await page.reload();
  const setup = home.getByRole("region", { name: "WhatsApp setup" });
  await expect(setup.getByRole("heading", { name: "Setup checklist complete" })).toBeVisible();
  await expect(setup.getByRole("link", { name: "WhatsApp settings" })).toHaveAttribute("href", "/whatsapp-settings");
  await expect(home.getByRole("link", { name: "Connect now" })).toHaveCount(0);
  await expect(home.getByRole("link", { name: "Open inbox" })).toHaveAttribute("href", "/inbox");
});

test("Team Lead Home stays focused on work without owner-only settings", async ({ page, baseURL }) => {
  const { onboardingReads } = await mockInbox(page, baseURL!, "TEAM_LEAD");
  await page.goto("/dashboard?billing=1&plan=Growth");
  const home = page.getByRole("main");
  await expect(home.getByRole("link", { name: "Open inbox" })).toHaveAttribute("href", "/inbox");
  await expect(home.getByRole("region", { name: "Daily tools" })).toBeVisible();
  await expect(home.locator('a[href="/whatsapp-settings"],a[href^="/dashboard/billing"]')).toHaveCount(0);
  expect(onboardingReads).toEqual([]);
});

test("Owner can switch Inbox numbers and open contact details on mobile", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { queries } = await mockInbox(page, baseURL!);
  await page.goto("/inbox");
  const picker = page.getByRole("complementary", { name: "Chat list" }).getByRole("combobox", { name: "WhatsApp number" });
  await openInboxFilters(page);
  await expect(picker).toHaveValue("");
  for (const select of [page.getByRole("combobox", { name: "Inbox channel", exact: true }), picker]) {
    await expect(select).toHaveCSS("background-repeat", "no-repeat");
    const box = await select.boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(44);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(390);
  }
  await picker.selectOption(number.id);
  await expect(page).toHaveURL(new URL(`/inbox?number=${number.id}&channel=WHATSAPP`, baseURL).toString());
  await openInboxFilters(page);
  await expect(picker).toHaveValue(number.id);
  await expect.poll(() => queries.at(-1)?.get("wabaNumberId")).toBe(number.id);
  expect(queries.at(-1)?.get("includePrimaryFallback")).toBe("true");

  await page.getByRole("button", { name: /Support line contact/ }).click();
  const details = page.getByRole("button", { name: "Contact details" });
  await expect(details).toHaveText("Details");
  await details.click();
  const panel = page.getByRole("complementary", { name: "Contact details" });
  await expect(panel).toBeVisible();
  await expect(panel.getByRole("button", { name: "Close details" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(details).toBeFocused();
  await page.getByRole("button", { name: "Back to chats" }).click();
  await openInboxFilters(page);
  await picker.selectOption("");
  await expect(page).toHaveURL(new URL("/inbox?number=", baseURL).toString());
  await expect(page.getByText("Other line contact", { exact: true })).toBeVisible();
  expect(queries.at(-1)?.has("wabaNumberId")).toBe(false);
});

test("An owner can assign and unassign a chat from Contact details", async ({ page, baseURL }) => {
  const { assignments } = await mockInbox(page, baseURL!);
  await page.goto(`/inbox?number=${number.id}`);
  await page.getByRole("button", { name: /Support line contact/ }).click();
  await page.getByRole("button", { name: "Contact details" }).click();
  const panel = page.getByRole("complementary", { name: "Contact details" });
  await panel.getByText("Chat assignment", { exact: true }).click();
  const picker = panel.getByRole("combobox", { name: "Assigned team member" });
  const save = panel.getByRole("button", { name: "Save assignment" });
  await expect(picker.getByRole("option", { name: "Active agent" })).toHaveCount(1);
  await expect(picker.getByRole("option", { name: "Pending agent" })).toHaveCount(0);
  await expect(save).toBeDisabled();
  await picker.selectOption(activeAgent.id);
  expect(assignments).toEqual([]);
  await save.click();
  await expect(panel.getByText("Assigned to Active agent")).toBeVisible();
  await picker.selectOption("");
  await save.click();
  await expect(panel.getByText("Assigned to Active agent")).toHaveCount(0);
  expect(assignments).toEqual([{ agentId: activeAgent.id }, { agentId: null }]);
});

test("Open inbox scopes the list to the number row, and All chats clears the scope", async ({ page, baseURL }) => {
  const { queries } = await mockInbox(page, baseURL!);
  await page.goto("/whatsapp-settings");
  const sections = page.getByRole("navigation", { name: "WhatsApp settings sections" });
  await expect(sections.getByRole("link", { name: "Connection" })).toHaveAttribute("href", "#primary-connection");
  await expect(sections.getByRole("link", { name: "Registration" })).toHaveCount(0);
  await sections.getByRole("link", { name: "Manage numbers" }).click();
  await expect(page).toHaveURL(/#whatsapp-numbers$/);
  const openInbox = page.getByRole("link", { name: "Open inbox", exact: true });
  await expect(openInbox).toHaveAttribute("href", `/inbox?number=${number.id}`);
  await openInbox.click();

  await expect(page).toHaveURL(new URL(`/inbox?number=${number.id}`, baseURL).toString());
  await openInboxFilters(page);
  await expect(page.getByText("Chats for this WhatsApp number")).toBeVisible();
  await expect(page.getByText("Support line contact", { exact: true })).toBeVisible();
  await expect(page.getByText("Other line contact", { exact: true })).toBeHidden();
  expect(queries.length).toBeGreaterThan(0);
  expect(queries.every((query) => query.get("wabaNumberId") === number.id && query.get("includePrimaryFallback") === "true")).toBe(true);

  await page.getByRole("link", { name: "All chats", exact: true }).click();
  await expect(page).toHaveURL(new URL("/inbox?channel=ALL", baseURL).toString());
  await expect(page.getByText("Other line contact", { exact: true })).toBeVisible();
  await expect(page.getByText("Chats for this WhatsApp number")).toBeHidden();
  expect(queries.at(-1)?.has("wabaNumberId")).toBe(false);
  expect(queries.at(-1)?.has("includePrimaryFallback")).toBe(false);
});

test("Inbox channel selection clears a saved WhatsApp number and retains separate channel scopes", async ({ page, baseURL }) => {
  const { queries, bulkReads } = await mockInbox(page, baseURL!);
  await page.addInitScript(id => localStorage.setItem("nx-inbox-default-number:fixture:operator", id), number.id);
  await page.goto(`/inbox?number=${number.id}`);
  const channels = page.getByRole("combobox", { name: "Inbox channel", exact: true });
  await expect(page.getByText("Support line contact", { exact: true })).toBeVisible();
  await openInboxFilters(page);
  await channels.selectOption("INSTAGRAM");
  await expect(page).toHaveURL(/\/inbox\?channel=INSTAGRAM$/);
  await expect(page.getByText("Instagram customer", { exact: true })).toBeVisible();
  await openInboxFilters(page);
  await expect(page.getByRole("combobox", { name: "WhatsApp number", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Mark all as read", exact: true })).toBeDisabled();
  expect(queries.at(-1)?.get("channel")).toBe("INSTAGRAM");
  expect(queries.at(-1)?.has("wabaNumberId")).toBe(false);
  for (const [channel, name] of [["FACEBOOK", "Messenger customer"], ["WEBCHAT", "Website visitor"]]) {
    await openInboxFilters(page);
    await channels.selectOption(channel);
    await expect(page.getByText(name, { exact: true })).toBeVisible();
    expect(queries.at(-1)?.get("channel")).toBe(channel);
  }
  await openInboxFilters(page);
  await channels.selectOption("ALL");
  await expect(page.getByText("Other line contact", { exact: true })).toBeVisible();
  await expect(page).toHaveURL(/\/inbox\?channel=ALL$/);
  expect(queries.at(-1)?.has("wabaNumberId")).toBe(false);
  expect(bulkReads).toEqual([]);
});

test("Changing number or returning to All chats protects an unsent reply", async ({ page, baseURL }) => {
  const { queries, sends } = await mockInbox(page, baseURL!, "BUSINESS_ADMIN", new Date().toISOString());
  await page.addInitScript(id => localStorage.setItem("nx-inbox-default-number:fixture:operator", id), number.id);
  await page.goto(`/inbox?number=${number.id}`);
  await page.getByRole("button", { name: /Support line contact/ }).click();
  const draft = page.getByRole("textbox", { name: "Message", exact: true });
  await draft.fill("Keep the reply draft");

  const picker = page.getByRole("combobox", { name: "WhatsApp number", exact: true });
  page.once("dialog", dialog => dialog.dismiss());
  await openInboxFilters(page);
  await picker.selectOption("");
  await expect(picker).toHaveValue(number.id);
  await expect(draft).toHaveValue("Keep the reply draft");

  const allChats = page.getByRole("link", { name: "All chats", exact: true });
  page.once("dialog", dialog => dialog.dismiss());
  await allChats.click();
  await expect(draft).toHaveValue("Keep the reply draft");
  page.once("dialog", dialog => dialog.accept());
  await allChats.click();
  await expect(page).toHaveURL(/\/inbox\?channel=ALL$/);
  await openInboxFilters(page);
  await expect(picker).toHaveValue("");
  await expect(page.getByText("Other line contact", { exact: true })).toBeVisible();
  expect(queries.at(-1)?.has("wabaNumberId")).toBe(false);
  expect(sends).toEqual([]);
});

test("Inbox Assigned filter narrows to a named team member and preserves the WhatsApp number", async ({ page, baseURL }) => {
  const { queries, assignments } = await mockInbox(page, baseURL!);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/inbox?number=${number.id}`);
  const filters = page.getByRole("group", { name: "Assignment filters" });
  await filters.getByRole("button", { name: "Assigned", exact: true }).click();
  const member = page.getByRole("combobox", { name: "Assigned to", exact: true });
  await expect(member).toBeEnabled();
  await expect(member).toHaveCSS("background-repeat", "no-repeat");
  await expect(member.getByRole("option", { name: "Pending agent" })).toHaveCount(0);
  await member.selectOption(activeAgent.id);
  await expect.poll(() => queries.at(-1)?.get("assignedAgentId")).toBe(activeAgent.id);
  expect(queries.at(-1)?.get("wabaNumberId")).toBe(number.id);
  await expect(page.getByText("Support line contact", { exact: true })).toBeVisible();
  await filters.getByRole("button", { name: "All", exact: true }).click();
  await expect(member).toHaveCount(0);
  await expect.poll(() => queries.at(-1)?.has("assignedAgentId")).toBe(false);
  expect(assignments).toEqual([]);
});

test("Agent social channels retain assignment restrictions and a channel switch confirms unsent text", async ({ page, baseURL }) => {
  const { queries } = await mockInbox(page, baseURL!, "AGENT", new Date().toISOString());
  await page.goto("/agent/inbox");
  await page.getByRole("button", { name: /Assigned contact.*1 unread message/ }).click();
  await page.getByRole("textbox", { name: "Message", exact: true }).fill("Keep this draft");
  page.once("dialog", d => d.dismiss());
  await openInboxFilters(page);
  await page.getByRole("combobox", { name: "Inbox channel", exact: true }).selectOption("INSTAGRAM");
  await expect(page.getByRole("textbox", { name: "Message", exact: true })).toHaveValue("Keep this draft");
  await expect(page.getByRole("combobox", { name: "Inbox channel", exact: true })).toHaveValue("ALL");
  page.once("dialog", d => d.accept());
  await page.getByRole("combobox", { name: "Inbox channel", exact: true }).selectOption("INSTAGRAM");
  await expect(page.getByText("Instagram customer", { exact: true })).toBeVisible();
  await expect(page).toHaveURL(/\/agent\/inbox\?channel=INSTAGRAM$/);
  expect(queries.every(q => q.get("assignedToMe") === "true" && !q.has("wabaNumberId"))).toBe(true);
});

test("an unavailable number shows the scoped error and does not fetch all chats", async ({ page, baseURL }) => {
  const { queries } = await mockInbox(page, baseURL!);
  await page.goto("/inbox?number=unavailable-number");
  await expect(page.getByRole("alert").filter({ hasText: "WhatsApp number not found." })).toBeVisible({ timeout: 15_000 });
  await openInboxFilters(page);
  await expect(page.getByText("Chats for this WhatsApp number")).toBeVisible();
  await expect(page.getByRole("complementary", { name: "Chat list" }).getByRole("combobox", { name: "WhatsApp number" })).toHaveValue("unavailable-number");
  await expect(page.getByText("Other line contact", { exact: true })).toBeHidden();
  expect(queries.length).toBeGreaterThan(0);
  expect(queries.every((query) => query.get("wabaNumberId") === "unavailable-number" && query.get("includePrimaryFallback") === "true")).toBe(true);
});

test("Agent inbox requests only assigned conversations even with a number query", async ({ page, baseURL }) => {
  const { queries, markedRead } = await mockInbox(page, baseURL!, "AGENT");
  for (const path of ["/agent/inbox", "/inbox"]) {
    const before = queries.length;
    await page.goto(`${path}?number=${number.id}`);
    await expect(page.getByText("Assigned contact", { exact: true })).toBeVisible();
    await expect(page.getByText("Chats for this WhatsApp number")).toBeHidden();
    await expect(page.getByRole("complementary", { name: "Chat list" }).getByRole("combobox", { name: "WhatsApp number" })).toHaveCount(0);
    expect(queries.length).toBeGreaterThan(before);
    if (path === "/agent/inbox") {
      await page.getByRole("button", { name: /Assigned contact.*1 unread message/ }).click();
      await expect.poll(() => markedRead).toEqual(["assigned"]);
      await page.getByRole("button", { name: "Contact details" }).click();
      await expect(page.getByRole("complementary", { name: "Contact details" }).getByText("Chat assignment", { exact: true })).toHaveCount(0);
    }
  }
  expect(queries.every((query) => query.get("assignedToMe") === "true" && !query.has("wabaNumberId") && !query.has("includePrimaryFallback"))).toBe(true);
});

for (const entry of [
  { path: "/agent/inbox", role: "AGENT", contact: /Assigned contact/, context: "an assigned agent" },
  { path: `/inbox?number=${number.id}`, role: "BUSINESS_ADMIN", contact: /Support line contact/, context: "a secondary number" },
] as const) {
  test(`Send form uses the open Inbox conversation for ${entry.context}`, async ({ page, baseURL }) => {
    const { formSends } = await mockInbox(page, baseURL!, entry.role);
    await page.goto(entry.path);
    await page.getByRole("button", { name: entry.contact }).click();
    await page.getByRole("button", { name: "Contact details" }).click();
    const panel = page.getByRole("complementary", { name: "Contact details" });
    await panel.getByRole("button", { name: "Send form", exact: true }).click();
    await panel.getByRole("button", { name: "Service feedback" }).click();
    await expect.poll(() => formSends).toEqual([{ formId: "form-feedback" }]);
    await expect(panel.getByRole("button", { name: "Send form", exact: true })).toHaveAttribute("aria-expanded", "false");
  });
}

test("Unread uses the number-scoped list, combines with search and clears after opening", async ({ page, baseURL }) => {
  const { queries, markedRead } = await mockInbox(page, baseURL!);
  await page.goto(`/inbox?number=${number.id}`);
  const unreadChat = page.getByRole("button", { name: /Support line contact.*2 unread messages/ });
  const readChat = page.getByRole("button", { name: /Resolved contact/ });
  const unread = page.getByRole("button", { name: "Unread", exact: true });
  await expect(unreadChat).toBeVisible();
  await expect(readChat).toBeVisible();
  await expect(unread).toHaveAttribute("aria-pressed", "false");
  await unread.press("Space");
  await expect(unread).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => queries.at(-1)?.get("unreadOnly")).toBe("true");
  await expect(readChat).toBeHidden();

  const search = page.getByRole("searchbox", { name: "Search chats" });
  await search.fill("Resolved");
  await expect.poll(() => queries.at(-1)?.get("search")).toBe("Resolved");
  expect(queries.at(-1)?.get("unreadOnly")).toBe("true");
  await expect(page.getByText("No unread chats match your search.")).toBeVisible();
  await search.fill("Support");
  await expect.poll(() => queries.at(-1)?.get("search")).toBe("Support");
  expect(queries.at(-1)?.get("unreadOnly")).toBe("true");
  await unreadChat.press("Enter");
  await expect.poll(() => markedRead).toEqual(["number"]);
  await expect(page.getByText("No unread chats match your search.")).toBeVisible();
  await expect(page.getByText("Support line contact", { exact: true })).toBeVisible();

  await unread.press("Enter");
  await expect(unread).toHaveAttribute("aria-pressed", "false");
  await expect.poll(() => queries.at(-1)?.has("unreadOnly")).toBe(false);
  await expect(page.getByRole("button", { name: /Support line contact/ })).toHaveAttribute("aria-current", "true");
  expect(queries.every((query) => query.get("wabaNumberId") === number.id && query.get("includePrimaryFallback") === "true")).toBe(true);
});

test("Inbox assignment filters stay distinct and toolbar icons remain readable in both themes", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
  const { queries } = await mockInbox(page, baseURL!);
  const countQueries: URLSearchParams[] = [];
  await page.route("**/api/v1/conversations/counts?*", async route => {
    const query = new URL(route.request().url()).searchParams;
    countQueries.push(query);
    return route.fulfill({ headers: { "Access-Control-Allow-Origin": new URL(baseURL!).origin }, json: { success: true, data: { all: 2, mine: 0, unassigned: 2, assigned: 0, unread: 1 } } });
  });
  await page.goto(`/inbox?number=${number.id}`);
  await expect(page.getByRole("button", { name: /Support line contact/ })).toBeVisible();
  const chatList = page.getByRole("complementary", { name: "Chat list" });
  const assignments = chatList.getByRole("group", { name: "Assignment filters" });
  const buttons = assignments.getByRole("button");
  const mine = assignments.getByRole("button", { name: "Mine", exact: true });
  const theme = chatList.getByRole("button", { name: "Toggle theme" });
  const backgrounds = () => buttons.evaluateAll((items) => items.map((item) => getComputedStyle(item).backgroundColor));

  await expect(buttons).toHaveText([/^All\s*2$/, /^Mine\s*0$/, /^Unassigned\s*2$/, /^Assigned\s*0$/]);
  for (const [label, count] of [["All", 2], ["Mine", 0], ["Unassigned", 2], ["Assigned", 0]] as const) {
    const button = assignments.getByRole("button", { name: label, exact: true });
    await expect(button).toHaveAccessibleDescription(`${count} WhatsApp chats across statuses`);
    await expect(button.locator('[aria-hidden="true"]')).toHaveText(String(count));
  }
  await expect(assignments.getByRole("button", { name: "All", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(assignments).toBeInViewport();
  expect(await assignments.evaluate((item) => item.scrollWidth <= item.clientWidth)).toBe(true);
  const light = await backgrounds();
  // The selected filter stands out; the others share one neutral surface.
  expect(new Set(light).size).toBe(2);
  await openInboxFilters(page);
  await expectReadablePalette(theme, "surface", "text");
  const lightToolbarBackground = (await controlAppearance(theme)).background;
  await theme.hover(); await expectReadablePalette(theme, "hover", "text");
  await page.mouse.move(0, 0); await expectKeyboardFocus(theme);
  await mine.press("Enter");
  await expect(mine).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => queries.at(-1)?.get("assignment")).toBe("mine");
  await expect(chatList.getByRole("group", { name: "Status filters" }).getByRole("button", { name: "All statuses" })).toHaveAttribute("aria-pressed", "true");
  await theme.click();
  await page.mouse.move(0, 0);
  await expect(theme).toHaveAttribute("title", "Switch to light mode");
  // The dark WhatsApp toolbar deliberately has its own surface palette.
  // Verify its actual contrast and state changes rather than a global token.
  // Let the colour change finish before reading the resting colour.
  await theme.evaluate((button) => Promise.all(button.getAnimations().map((item) => item.finished.catch(() => undefined))));
  const darkToolbar = await controlAppearance(theme);
  expect(darkToolbar.background).not.toBe(lightToolbarBackground);
  expect(darkToolbar.background).not.toBe("rgba(0, 0, 0, 0)");
  expect(darkToolbar.contrast).toBeGreaterThanOrEqual(4.5);
  await theme.hover();
  await expect.poll(async () => (await controlAppearance(theme)).background).not.toBe(darkToolbar.background);
  expect((await controlAppearance(theme)).contrast).toBeGreaterThanOrEqual(4.5);
  await page.mouse.move(0, 0); await expectKeyboardFocus(theme);
  const dark = await backgrounds();
  expect(new Set(dark).size).toBe(2);
  expect(dark.every((background, index) => background !== light[index] && background !== "rgb(255, 255, 255)")).toBe(true);

  await page.setViewportSize({ width: 1280, height: 800 });
  // Focusing the theme button scrolled the open Filters panel.
  await assignments.scrollIntoViewIfNeeded();
  await expect(assignments).toBeInViewport();
  expect(await assignments.evaluate((item) => item.scrollWidth <= item.clientWidth)).toBe(true);
  const appearance = page.getByRole("button", { name: "Appearance", exact: true });
  await expectReadablePalette(appearance, "surface", "muted");
  await expectKeyboardFocus(appearance);
  await theme.click();
  await page.mouse.move(0, 0);
  await expect(theme).toHaveAttribute("title", "Switch to dark mode");
  // Mine is selected now, so compare the palette rather than each position.
  expect(new Set(await backgrounds())).toEqual(new Set(light));
  await expectReadablePalette(theme, "surface", "text");
  expect(countQueries.length).toBeGreaterThan(0);
  expect(countQueries.every(query => query.get("inbox") === "1" && query.get("wabaNumberId") === number.id)).toBe(true);
  expect(queries.every(query => query.get("wabaNumberId") === number.id && query.get("includePrimaryFallback") === "true")).toBe(true);
});

test("Inbox keeps the latest server filter when an older request is delayed", async ({ page, baseURL }) => {
  const { queries } = await mockInbox(page, baseURL!);
  let releaseOpen = () => {};
  const openResponse = new Promise<void>((resolve) => { releaseOpen = resolve; });
  let canceledOpen = false;
  page.on("requestfailed", (request) => {
    const url = new URL(request.url());
    if (url.pathname === "/api/v1/conversations" && url.searchParams.get("status") === "open") {
      canceledOpen = true;
    }
  });
  await page.route((url) => url.pathname === "/api/v1/conversations" && url.searchParams.has("status"), async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const open = new URL(route.request().url()).searchParams.get("status") === "open";
    if (open) await openResponse;
    await route.fulfill({
      headers: { "Access-Control-Allow-Origin": new URL(baseURL!).origin },
      json: { success: true, data: [conversation(open ? "open" : "done", open ? "Open customer" : "Done customer")] },
    }).catch((error) => { if (!open) throw error; });
  });

  try {
    await page.goto(`/inbox?number=${number.id}`);
    await expect(page.getByRole("button", { name: /Support line contact/ })).toBeVisible();
    const assignments = page.getByRole("group", { name: "Assignment filters" });
    await assignments.getByRole("button", { name: "Assigned", exact: true }).click();
    await expect.poll(() => queries.at(-1)?.get("assignment")).toBe("assigned");
    const statuses = page.getByRole("group", { name: "Status filters" });
    const openRequest = page.waitForRequest((request) => request.method() === "GET" && new URL(request.url()).searchParams.get("status") === "open");
    await statuses.getByRole("button", { name: "Open", exact: true }).click();
    const openQuery = new URL((await openRequest).url()).searchParams;
    expect(openQuery.get("assignment")).toBe("assigned");
    expect(openQuery.get("wabaNumberId")).toBe(number.id);

    await statuses.getByRole("button", { name: "Done", exact: true }).click();
    await expect(page.getByRole("button", { name: /Done customer/ })).toBeVisible();
    await expect.poll(() => canceledOpen).toBe(true);
    releaseOpen();
    await expect(page.getByRole("button", { name: /Open customer/ })).toHaveCount(0);
  } finally {
    releaseOpen();
  }
});

test("Inbox customer activity and composer actions use aligned theme-aware buttons", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => localStorage.setItem("nx-theme", "dark"));
  const { sends, templateSends, quickReplySends } = await mockInbox(page, baseURL!, "BUSINESS_ADMIN", new Date(Date.now() - 60 * 60 * 1000).toISOString());
  await page.goto(`/dashboard/inbox?number=${number.id}`, { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: /Support line contact/ }).click();
  const templates = page.getByRole("button", { name: "Templates", exact: true });
  const quickReplies = page.getByRole("button", { name: "Quick replies", exact: true });
  const boxes = await Promise.all([templates.boundingBox(), quickReplies.boundingBox()]);
  expect(boxes.map((box) => [box?.y, box?.height])).toEqual(Array(2).fill([boxes[0]?.y, 32]));
  await page.mouse.move(0, 0); await expectReadablePalette(templates, "surface", "text");
  const resting = (await controlAppearance(templates)).background;
  await templates.hover();
  await expectReadablePalette(templates, "raised", "text");
  const hovering = (await controlAppearance(templates)).background; expect(hovering).not.toBe(resting);
  await templates.click();
  await expect(templates).toHaveAttribute("aria-expanded", "true");
  await expectReadablePalette(templates, "selected");
  expect((await controlAppearance(templates)).background).not.toBe(hovering);
  await expect(page.getByRole("region", { name: "Approved WhatsApp templates" })).toBeVisible();
  await templates.press("Escape");
  await expect(templates).toBeFocused();
  await expectKeyboardFocus(templates);
  await quickReplies.hover(); await expectReadablePalette(quickReplies, "raised", "text");
  await quickReplies.click();
  await expect(quickReplies).toHaveAttribute("aria-expanded", "true"); await expectReadablePalette(quickReplies, "selected");
  await expect(page.getByRole("searchbox", { name: "Search quick replies" })).toBeVisible();
  await quickReplies.click();

  await page.getByRole("button", { name: "Contact details", exact: true }).click();
  const details = page.getByRole("complementary", { name: "Contact details" });
  await details.getByText("Customer activity", { exact: true }).click();
  for (const [label, href] of [["All orders", "/commerce/orders"], ["All appointments", "/appointments"], ["All deals", "/leads"]]) {
    const link = details.getByRole("link", { name: label, exact: true });
    await expect(link).toHaveAttribute("href", href);
    await expect(link).toHaveCSS("height", "32px");
    await expect(link).toHaveCSS("border-top-width", "1px");
    await expect(link).toHaveCSS("text-decoration-line", "none");
    await link.hover();
    await expectReadablePalette(link, "raised", "text");
    await expectKeyboardFocus(link);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.evaluate(() => {
    localStorage.setItem("nx-theme", "light");
    window.dispatchEvent(new Event("nx-theme-changed"));
  });
  const allDeals = details.getByRole("link", { name: "All deals", exact: true });
  await allDeals.hover(); await expectReadablePalette(allDeals, "hover", "text"); await expectKeyboardFocus(allDeals);
  await details.getByRole("button", { name: "Close details", exact: true }).click();
  await page.mouse.move(0, 0); await expectReadablePalette(templates, "surface", "text");
  await templates.hover(); await expectReadablePalette(templates, "hover", "text");
  await templates.click(); await expect(templates).toHaveAttribute("aria-expanded", "true"); await expectReadablePalette(templates, "selected");
  await templates.press("Escape"); await expectKeyboardFocus(templates);
  expect([...sends, ...templateSends, ...quickReplySends]).toEqual([]);
});

test("Inbox searches emojis on a narrow screen and sends an optional signature with text only", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { sends } = await mockInbox(page, baseURL!);
  await page.goto(`/inbox?number=${number.id}`);
  await page.getByRole("button", { name: /Support line contact/ }).click();
  const composer = page.getByRole("textbox", { name: "Message", exact: true });
  await composer.fill("Hello");
  await composer.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(2, 2));
  await page.getByRole("button", { name: "Emoji", exact: true }).click();
  const picker = page.getByRole("dialog", { name: "Choose an emoji" });
  await picker.getByPlaceholder("Search").fill("rocket");
  await picker.getByRole("button", { name: "rockets", exact: true }).click();
  await expect(composer).toHaveValue("He🚀llo");
  await expect(composer).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

  const signature = page.getByRole("button", { name: "Include agent signature" });
  await expect(signature).toHaveAttribute("aria-pressed", "false");
  await signature.click();
  await expect(signature).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect.poll(() => sends).toEqual([{ body: "He🚀llo", includeSignature: true }]);
  await signature.click();
  await composer.fill("Unsigned reply");
  await composer.press("Enter");
  await expect.poll(() => sends.at(-1)).toEqual({ body: "Unsigned reply" });
});

test.describe("Inbox location and audio composer", () => {
  test("discards a pending GPS fix when the operator switches conversations", async ({ page, baseURL }) => {
    const { locations } = await mockInbox(page, baseURL!);
    await page.addInitScript(() => {
      const pending: PositionCallback[] = [];
      Object.defineProperty(navigator.geolocation, "getCurrentPosition", { value: (callback: PositionCallback) => pending.push(callback) });
      (window as Window & { finishTestLocation?: () => void }).finishTestLocation = () => {
        pending[0]({ coords: { latitude: 10, longitude: 20 } } as GeolocationPosition);
        pending[1]({ coords: { latitude: 30, longitude: 40 } } as GeolocationPosition);
      };
    });
    await page.goto(`/inbox?number=${number.id}`);
    await page.getByRole("button", { name: /Support line contact/ }).click();
    const location = page.getByRole("button", { name: "Send location", exact: true });
    await location.click();
    await expect(location).toBeDisabled();
    await page.getByRole("button", { name: /Resolved contact/ }).click();
    await location.click();
    await page.evaluate(() => (window as Window & { finishTestLocation?: () => void }).finishTestLocation?.());
    await expect.poll(() => locations).toEqual([{ latitude: 30, longitude: 40 }]);
  });

  test("sends one current pin and uploads a recording only after preview confirmation", async ({ page, context, baseURL }) => {
    const { locations, audioUploads, audioSends } = await mockInbox(page, baseURL!);
    await context.grantPermissions(["geolocation"], { origin: new URL(baseURL!).origin });
    await context.setGeolocation({ latitude: 25.61, longitude: 85.14 });
    await page.addInitScript(() => {
      Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
        value: async () => {
          const audio = new AudioContext();
          const oscillator = audio.createOscillator();
          const stream = audio.createMediaStreamDestination();
          oscillator.connect(stream);
          oscillator.start();
          await audio.resume();
          (window as Window & { testRecordingContext?: AudioContext }).testRecordingContext = audio;
          return stream.stream;
        },
      });
    });
    await page.goto(`/inbox?number=${number.id}`);
    await page.getByRole("button", { name: /Support line contact/ }).click();
    await page.getByRole("button", { name: "Send location", exact: true }).click();
    await expect.poll(() => locations).toEqual([{ latitude: 25.61, longitude: 85.14 }]);

    const composer = page.getByRole("textbox", { name: "Message", exact: true });
    await composer.fill("Keep my draft");
    await page.getByRole("button", { name: "Record audio", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: "Recording audio" })).toBeVisible();
    await page.waitForFunction(() => ((window as Window & { testRecordingContext?: AudioContext }).testRecordingContext?.currentTime ?? 0) > 0.4);
    await page.getByRole("button", { name: "Stop recording", exact: true }).click();
    await expect(page.getByLabel("Audio recording preview")).toBeVisible();
    expect(audioUploads).toEqual([]);
    await page.getByRole("button", { name: "Send audio", exact: true }).click();
    await expect.poll(() => audioSends).toEqual([{ body: "", mediaUrl: "https://example.test/recorded-audio.m4a", mediaType: "audio" }]);
    expect(audioUploads).toEqual([{ type: expect.stringMatching(/^audio\/(mp4|ogg)$/), size: expect.any(Number) }]);
    expect(audioUploads[0].size).toBeGreaterThan(0);
    await expect(composer).toHaveValue("Keep my draft");
    await expect(page.getByLabel("Audio recording preview")).toHaveCount(0);
  });
});

test("Inbox Quick replies support slash selection and search without sending a message", async ({ page, baseURL }) => {
  await page.clock.install({ time: new Date("2026-11-10T12:00:00Z") });
  const { sends } = await mockInbox(page, baseURL!, "BUSINESS_ADMIN", "2026-11-10T11:00:00Z");
  await page.goto(`/inbox?number=${number.id}`);
  await page.getByRole("button", { name: /Support line contact/ }).click();
  const composer = page.getByRole("textbox", { name: "Message", exact: true });
  await composer.fill("/unknown");
  await expect(page.getByText("No matching quick replies.")).toBeVisible();
  await composer.press("Enter");
  expect(sends).toEqual([]);
  await composer.fill("/ho");
  const hours = page.getByRole("button", { name: /Business hours.*\/hours/ });
  await expect(hours).toBeVisible();
  await expect(page.getByRole("button", { name: /Store location.*\/location/ })).toHaveCount(0);
  await composer.press("ArrowDown");
  await expect(hours).toBeFocused();
  await hours.press("Enter");
  await expect(composer).toHaveValue("We are open from 9 am to 5 pm.");
  await expect(composer).toBeFocused();
  expect(sends).toEqual([]);

  await page.getByRole("button", { name: "Quick replies", exact: true }).click();
  await page.getByRole("searchbox", { name: "Search quick replies" }).fill("Main Street");
  await expect(hours).toHaveCount(0);
  await page.getByRole("button", { name: /Store location.*\/location/ }).click();
  const expected = "We are open from 9 am to 5 pm.\nThe shop is on Main Street.";
  await expect(composer).toHaveValue(expected);
  expect(sends).toEqual([]);
  await composer.press("Enter");
  await expect.poll(() => sends).toEqual([{ body: expected }]);
});

test("Inbox reviews rich EDIT replies before explicitly sending to the active conversation", async ({ page, baseURL }) => {
  await page.clock.install({ time: new Date("2026-11-10T12:00:00Z") });
  const { quickReplySends } = await mockInbox(page, baseURL!, "BUSINESS_ADMIN", "2026-11-10T11:00:00Z");
  await page.goto(`/inbox?number=${number.id}`);
  await page.getByRole("button", { name: /Support line contact/ }).click();
  const composer = page.getByRole("textbox", { name: "Message", exact: true });
  const pickerRequest = page.waitForRequest((request) => new URL(request.url()).pathname === "/api/v1/canned-replies");
  await composer.fill("/photo");
  expect(new URL((await pickerRequest).url()).searchParams.get("conversationId")).toBe("number");
  await page.getByRole("button", { name: /Menu photo.*\/photo/ }).click();

  const review = page.getByRole("region", { name: "Review quick reply" });
  await expect(review.getByText("Menu for Support", { exact: true })).toBeVisible();
  expect(quickReplySends).toEqual([]);
  await review.getByRole("button", { name: "Cancel" }).click();
  await expect(review).toHaveCount(0);
  expect(quickReplySends).toEqual([]);

  await composer.fill("/phot");
  await page.getByRole("button", { name: /Menu photo.*\/photo/ }).click();
  await review.getByRole("button", { name: "Send quick reply" }).click();
  await expect.poll(() => quickReplySends).toEqual([{ conversationId: "number" }]);
});

test("A saved location request reaches the Inbox review and sends once after confirmation", async ({ page, baseURL }) => {
  await page.clock.install({ time: new Date("2026-11-10T12:00:00Z") });
  await mockInbox(page, baseURL!, "BUSINESS_ADMIN", "2026-11-10T11:00:00Z");
  const sends: unknown[] = [];
  let saved: Record<string, unknown> | undefined;
  await page.route(/\/api\/v1\/canned-replies(?:[/?]|$)/, async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const headers = {
      "Access-Control-Allow-Origin": new URL(baseURL!).origin,
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const fulfill = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (path.endsWith("/number-options")) return fulfill({ numbers: [number], canUseAll: true });
    if (path.endsWith("/send")) {
      sends.push(request.postDataJSON());
      return fulfill({ sent: 1, total: 1, error: null });
    }
    if (request.method() === "POST") {
      const draft = request.postDataJSON();
      saved = { ...draft, id: "request-location", body: draft.steps[0].text, additionalMessages: [] };
      return fulfill(saved);
    }
    return fulfill(saved ? [saved] : []);
  });

  await page.goto("/canned-replies");
  await page.getByRole("button", { name: "New quick reply", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "New quick reply" });
  await dialog.getByLabel("Name", { exact: true }).fill("Request location");
  await dialog.getByLabel("Shortcut", { exact: true }).fill("request-location");
  await dialog.getByRole("radio", { name: "Choose numbers" }).check();
  await dialog.getByRole("checkbox", { name: /Support/ }).check();
  await dialog.getByRole("combobox", { name: "Message 1 format" }).selectOption("location_request");
  await dialog.getByRole("textbox", { name: "Message 1", exact: true }).fill("Share your location, {{first_name}}.");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(saved).toMatchObject({ mode: "EDIT", wabaNumberIds: [number.id], steps: [{ type: "location_request", text: "Share your location, {{first_name}}." }] });
  expect(sends).toEqual([]);

  await page.goto(`/inbox?number=${number.id}`);
  await page.getByRole("button", { name: /Support line contact/ }).click();
  await page.getByRole("textbox", { name: "Message", exact: true }).fill("/request-location");
  await page.getByRole("button", { name: /Request location.*\/request-location/ }).click();
  const review = page.getByRole("region", { name: "Review quick reply" });
  await expect(review.getByText("Ask for location", { exact: true })).toBeVisible();
  await expect(review.getByText("Share your location, Support.", { exact: true })).toBeVisible();
  expect(sends).toEqual([]);
  await review.getByRole("button", { name: "Send quick reply" }).click();
  await expect.poll(() => sends).toEqual([{ conversationId: "number" }]);
});

test("Inbox Quick reply variables follow the selected contact and logged-in operator", async ({ page, baseURL }) => {
  await page.clock.install({ time: new Date("2026-11-10T12:00:00Z") });
  const { openedConvo, sends } = await mockInbox(page, baseURL!, "BUSINESS_ADMIN", "2026-11-10T11:00:00Z");
  openedConvo.agent = { id: "another-agent", name: "Assigned colleague" };
  const resolvedSends: unknown[] = [];
  await page.route("**/api/v1/conversations/resolved/messages", (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    resolvedSends.push(route.request().postDataJSON());
    return route.fulfill({
      headers: { "Access-Control-Allow-Origin": new URL(baseURL!).origin },
      json: { success: true, data: { messageId: "sent" } },
    });
  });
  await page.goto(`/inbox?number=${number.id}`);
  const composer = page.getByRole("textbox", { name: "Message", exact: true });
  const choose = async (name: RegExp, shortcut: string) => {
    await composer.fill(shortcut);
    const reply = page.getByRole("button", { name });
    await expect(reply).toBeVisible();
    await reply.click();
  };
  await page.getByRole("button", { name: /Support line contact/ }).click();
  await choose(/Personal greeting.*Hi Support/, "/personal");
  await expect(composer).toHaveValue("Hi Support. Support line contact at +12025550101, this is Operator. {{custom}}");
  await choose(/Personal sequence/, "/personal-sequence");
  const sequence = page.getByRole("region", { name: "Quick reply sequence" });
  await expect(sequence.getByRole("textbox", { name: "Message 1", exact: true })).toHaveValue("Hi Support line contact.");
  await expect(sequence.getByRole("textbox", { name: "Message 2", exact: true })).toHaveValue("We will call +12025550101. — Operator");
  const backToChats = page.getByRole("button", { name: "Back to chats" });
  if (await backToChats.isVisible()) await backToChats.click();
  await page.getByRole("button", { name: /Resolved contact/ }).click();
  await expect(sequence).toHaveCount(0);
  await expect(composer).toHaveValue("");
  await choose(/Personal greeting.*Hi Resolved/, "/personal");
  const body = "Hi Resolved. Resolved contact at +12025550103, this is Operator. {{custom}}";
  await expect(composer).toHaveValue(body);
  expect(sends).toEqual([]);
  expect(resolvedSends).toEqual([]);
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect.poll(() => resolvedSends).toEqual([{ body }]);
  expect(sends).toEqual([]);
});

test("Assigned Agent reviews and sends Quick reply messages in order with one request per click", async ({ page, baseURL }) => {
  await page.clock.install({ time: new Date("2026-11-10T12:00:00Z") });
  const { sends } = await mockInbox(page, baseURL!, "AGENT", "2026-11-10T11:00:00Z");
  const attempts: unknown[] = [];
  await page.route("**/api/v1/conversations/assigned/messages", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    attempts.push(route.request().postDataJSON());
    if (attempts.length === 2 || attempts.length === 3) {
      const rejected = attempts.length === 2;
      return route.fulfill({
        status: rejected ? 404 : 402,
        headers: { "Access-Control-Allow-Origin": new URL(baseURL!).origin },
        json: { success: false, error: { code: rejected ? "NOT_FOUND" : "INSUFFICIENT_CREDITS", message: rejected ? "Conversation not found." : "Test payment error." } },
      });
    }
    return route.fallback();
  });
  await page.goto("/agent/inbox");
  await page.getByRole("button", { name: /Assigned contact/ }).click();
  const composer = page.getByRole("textbox", { name: "Message", exact: true });
  await composer.fill("/welcome");
  await expect(page.getByRole("button", { name: /Welcome sequence.*3 messages/ })).toBeVisible();
  await composer.press("Enter");
  const review = page.getByRole("region", { name: "Quick reply sequence" });
  await expect(review).toBeFocused();
  await expect(review.getByRole("textbox", { name: "Message 2", exact: true })).toHaveValue("Third in original order.");
  await expect(review.getByRole("textbox", { name: "Message 3", exact: true })).toHaveValue("Second in original order.");
  await review.getByRole("textbox", { name: "Message 1", exact: true }).fill("Edited first message.");
  expect(attempts).toEqual([]);

  await review.getByRole("button", { name: "Send message 1 of 3" }).click();
  const sendSecond = review.getByRole("button", { name: "Send message 2 of 3" });
  await expect(sendSecond).toBeEnabled();
  expect(attempts).toEqual([{ body: "Edited first message." }]);
  await expect(review.getByRole("textbox", { name: "Message 1", exact: true })).toBeDisabled();
  await sendSecond.click();
  await expect(review.getByRole("alert")).toHaveText("Conversation not found.");
  await expect(sendSecond).toBeEnabled();
  await sendSecond.click();
  await expect(review.getByRole("alert")).toContainText("The send could not be confirmed.");
  await expect(sendSecond).toBeDisabled();
  expect(attempts).toHaveLength(3);
  await review.getByRole("button", { name: "I checked that it wasn’t sent" }).click();
  await expect(sendSecond).toBeEnabled();
  expect(attempts).toHaveLength(3);
  await sendSecond.click();
  await review.getByRole("button", { name: "Send message 3 of 3" }).click();
  await expect(review).toHaveCount(0);
  expect(sends).toEqual([
    { body: "Edited first message." },
    { body: "Third in original order." },
    { body: "Second in original order." },
  ]);
  expect(attempts).toHaveLength(5);
});

test("Switching Inbox conversations discards the sequence and expiry blocks the next send", async ({ page, baseURL }) => {
  await page.clock.install({ time: new Date("2026-11-10T12:00:00Z") });
  const { sends } = await mockInbox(page, baseURL!, "BUSINESS_ADMIN", "2026-11-09T12:01:00Z");
  let releaseSend!: () => void;
  const sendGate = new Promise<void>((resolve) => { releaseSend = resolve; });
  await page.route("**/api/v1/conversations/number/messages", async (route) => {
    if (route.request().method() === "POST") await sendGate;
    return route.fallback();
  });
  const contact = page.getByRole("button", { name: /Support line contact/ });
  const review = page.getByRole("region", { name: "Quick reply sequence" });
  const sendFirst = review.getByRole("button", { name: "Send message 1 of 3" });
  const openSequence = async () => {
    await page.getByRole("button", { name: "Quick replies", exact: true }).click();
    await page.getByRole("button", { name: /Welcome sequence/ }).click();
    await expect(sendFirst).toBeVisible();
  };
  await page.goto(`/inbox?number=${number.id}`);
  await contact.click();
  await openSequence();
  await review.getByRole("textbox", { name: "Message 1", exact: true }).fill("Original conversation send.");
  const sendRequested = page.waitForRequest((request) =>
    request.method() === "POST" && new URL(request.url()).pathname.endsWith("/number/messages"));
  try {
    await sendFirst.click();
    await sendRequested;
    await page.getByRole("button", { name: /Resolved contact/ }).click();
    await expect(review).toHaveCount(0);
    await expect(page.getByRole("textbox", { name: "Message", exact: true })).toHaveValue("");
  } finally {
    releaseSend();
  }
  await expect.poll(() => sends).toEqual([{ body: "Original conversation send." }]);
  await contact.click();
  await openSequence();
  await expect(review.getByRole("textbox", { name: "Message 1", exact: true })).toHaveValue("First in saved order.");
  await page.clock.fastForward(60_000);
  await expect(page.getByText("24-hour WhatsApp reply window expired.")).toBeVisible();
  await expect(sendFirst).toBeDisabled();
  expect(sends).toHaveLength(1);
});

test("WhatsApp reply window expires without losing the draft and reopens on new inbound", async ({ page, baseURL }) => {
  await page.clock.install({ time: new Date("2026-11-10T12:00:00Z") });
  const { openedConvo, sends } = await mockInbox(page, baseURL!, "BUSINESS_ADMIN", "2026-11-09T12:01:00Z");
  await page.goto(`/inbox?number=${number.id}`);
  await page.getByRole("button", { name: /Support line contact/ }).click();
  await expect(page.getByText("24-hour WhatsApp reply window open")).toBeVisible();
  await expect(page.getByLabel("WhatsApp reply window: 1m left", { exact: true })).toBeVisible();

  const composer = page.locator("textarea");
  const quickReplies = page.getByRole("button", { name: "Quick replies", exact: true });
  await composer.fill("Hello!");
  await quickReplies.click();
  await expect(quickReplies).toHaveAttribute("aria-expanded", "true");
  await page.getByRole("button", { name: /Business hours.*\/hours/ }).press("Enter");
  const draft = "Hello!\nWe are open from 9 am to 5 pm.";
  await expect(composer).toHaveValue(draft);
  expect(sends).toEqual([]);

  await page.clock.fastForward(60_000);
  await expect(page.getByText("24-hour WhatsApp reply window expired.")).toBeVisible();
  await expect(page.getByText("Use an approved template or wait for the contact to reply.")).toBeVisible();
  await expect(composer).toBeDisabled();
  await expect(composer).toHaveValue(draft);
  await expect(page.getByRole("button", { name: "Attach" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Send location" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Send", exact: true })).toBeDisabled();
  expect(sends).toEqual([]);

  openedConvo.lastInboundAt = "2026-11-10T12:01:00Z";
  await page.clock.fastForward(15_000);
  await expect(page.getByText("24-hour WhatsApp reply window open")).toBeVisible();
  await expect(composer).toBeEnabled();
  await composer.press("Enter");
  await expect.poll(() => sends).toEqual([{ body: draft }]);
});

test("An unknown WhatsApp reply window keeps the composer available", async ({ page, baseURL }) => {
  const { sends } = await mockInbox(page, baseURL!, "BUSINESS_ADMIN", null);
  await page.goto(`/inbox?number=${number.id}`);
  await page.getByRole("button", { name: /Support line contact/ }).click();
  await expect(page.getByText("24-hour WhatsApp reply window unavailable.")).toBeVisible();
  const composer = page.getByPlaceholder("Type a message");
  await expect(composer).toBeEnabled();
  await composer.fill("Message with unconfirmed window");
  await composer.press("Enter");
  await expect.poll(() => sends).toEqual([{ body: "Message with unconfirmed window" }]);
});

for (const realtime of [true, false]) {
  test(`Outbound delivery receipts update the open inbox over ${realtime ? "realtime" : "polling"}`, async ({ page, baseURL }) => {
    if (!realtime) await page.clock.install();
    const { openedConvo, publishStatus } = await mockInbox(page, baseURL!, "AGENT", null, realtime);
    const createdAt = new Date().toISOString();
    const outbound: FixtureMessage = { id: "outbound", content: "Shipping update", direction: "OUTBOUND", status: "SENT", createdAt };
    openedConvo.messages.push(
      outbound,
      { id: "queued", content: "Queued update", direction: "OUTBOUND", status: "PENDING", createdAt },
      { id: "failed", content: "Missed update", direction: "OUTBOUND", status: "FAILED", createdAt },
      { id: "received", content: "Thanks", direction: "INBOUND", status: "READ", createdAt },
      { id: "legacy", content: "Archived message", direction: "OUTBOUND", createdAt },
    );

    await page.goto("/agent/inbox");
    await page.getByRole("button", { name: /Assigned contact/ }).click();
    await expect(page.getByTitle(realtime ? "Realtime connected" : "Polling every 15s")).toBeVisible();
    const receipt = (message: string, name: string) => page.locator(".group").filter({
      has: page.getByText(message, { exact: true }),
    }).getByRole("img", { name, exact: true });
    const listReceipt = (name: string) => page.getByRole("button", { name: /Assigned contact/ }).getByRole("img", { name, exact: true });
    await expect(receipt("Queued update", "Pending")).toBeVisible();
    await expect(receipt("Shipping update", "Sent")).toBeVisible();
    await expect(listReceipt("Sent")).toBeVisible();
    await expect(receipt("Missed update", "Failed to deliver")).toHaveText("Failed");
    await expect(receipt("Thanks", "Read")).toHaveCount(0);
    await expect(receipt("Archived message", "Sent")).toHaveCount(0);

    outbound.status = "DELIVERED";
    if (realtime) publishStatus();
    else await page.clock.fastForward(15_000);
    await expect(receipt("Shipping update", "Delivered")).toBeVisible();
    await expect(listReceipt("Delivered")).toBeVisible();
    await expect(receipt("Shipping update", "Sent")).toHaveCount(0);

    outbound.status = "READ";
    if (realtime) publishStatus();
    else await page.clock.fastForward(15_000);
    await expect(receipt("Shipping update", "Read")).toBeVisible();
    await expect(listReceipt("Read")).toBeVisible();
    await expect(receipt("Shipping update", "Delivered")).toHaveCount(0);
  });
}

for (const resume of ["focus", "pageshow", "visibilitychange", "online"] as const) {
  test(`Returning to Inbox via ${resume} catches a missed read receipt while realtime stays connected`, async ({ page, baseURL }) => {
    const { openedConvo } = await mockInbox(page, baseURL!, "AGENT", null, true);
    const outbound: FixtureMessage = { id: "missed-receipt", content: "Read while away", direction: "OUTBOUND", status: "SENT", createdAt: new Date().toISOString() };
    openedConvo.messages.push(outbound);
    await page.goto("/agent/inbox");
    await page.getByRole("button", { name: /Assigned contact/ }).click();
    await expect(page.getByTitle("Realtime connected")).toBeVisible();
    const bubble = page.locator(".group").filter({ has: page.getByText("Read while away", { exact: true }) });
    await expect(bubble.getByRole("img", { name: "Sent", exact: true })).toBeVisible();
    // The signed callback has persisted READ; its realtime hint was missed.
    outbound.status = "READ";
    await page.evaluate(event => {
      if (event === "visibilitychange") document.dispatchEvent(new Event(event));
      else window.dispatchEvent(new Event(event));
    }, resume);
    await expect(bubble.getByRole("img", { name: "Read", exact: true })).toBeVisible();
    await expect(bubble.getByRole("img", { name: "Read", exact: true })).toHaveCSS("color", "rgb(24, 121, 148)");
    await expect(page.getByRole("button", { name: /Assigned contact/ }).getByRole("img", { name: "Read", exact: true })).toBeVisible();
    await expect(page.getByTitle("Realtime connected")).toBeVisible();
  });
}

test("Resume hints do not refetch a hidden Inbox; becoming visible reconciles the saved receipt", async ({ page, baseURL }) => {
  const { openedConvo, queries } = await mockInbox(page, baseURL!, "AGENT", null, true);
  const outbound: FixtureMessage = { id: "hidden-receipt", content: "Read while hidden", direction: "OUTBOUND", status: "SENT", createdAt: new Date().toISOString() };
  openedConvo.messages.push(outbound);
  await page.goto("/agent/inbox");
  await page.getByRole("button", { name: /Assigned contact/ }).click();
  const bubble = page.locator(".group").filter({ has: page.getByText("Read while hidden", { exact: true }) });
  await expect(page.getByTitle("Realtime connected")).toBeVisible();
  await expect(bubble.getByRole("img", { name: "Sent", exact: true })).toBeVisible();
  // Opening a chat marks it read and refreshes it; let that finish first.
  await page.waitForLoadState("networkidle");
  const reads = queries.length;
  outbound.status = "READ";
  await page.evaluate(async () => {
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
    for (const event of ["focus", "pageshow", "online"]) window.dispatchEvent(new Event(event));
    document.dispatchEvent(new Event("visibilitychange"));
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  });
  expect(queries).toHaveLength(reads);
  await expect(bubble.getByRole("img", { name: "Sent", exact: true })).toBeVisible();
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(bubble.getByRole("img", { name: "Read", exact: true })).toBeVisible();
});

test("An assigned Agent can preview and confirm an approved template after the WhatsApp window expires", async ({ page, baseURL }) => {
  const { templateSends, completeTemplateSend } = await mockInbox(page, baseURL!, "AGENT", "2025-11-09T12:01:00Z");
  await page.goto("/agent/inbox");
  await page.getByRole("button", { name: /Assigned contact/ }).click();
  await expect(page.getByText("24-hour WhatsApp reply window expired.")).toBeVisible();

  await page.getByRole("button", { name: "Templates", exact: true }).click();
  const picker = page.getByRole("region", { name: "Approved WhatsApp templates" });
  await picker.getByRole("button", { name: /appointment_reminder/ }).click();
  await expect(picker.getByText(approvedTemplate.bodyText)).toBeVisible();
  expect(templateSends).toEqual([]);
  await picker.getByRole("button", { name: "Confirm template send" }).click();
  await expect(picker.getByRole("button", { name: "Submitting…" })).toBeDisabled();
  await expect.poll(() => templateSends).toEqual([{ templateId: approvedTemplate.id }]);
  completeTemplateSend();
  await expect(page.getByText("Template submitted.")).toBeVisible();
  await expect(picker).toBeHidden();
  expect(templateSends).toEqual([{ templateId: approvedTemplate.id }]);
});

test("Template variables render in the preview and send with the explicit confirmation", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { templateSends, completeTemplateSend } = await mockInbox(page, baseURL!, "AGENT");
  await page.goto("/agent/inbox");
  await page.getByRole("button", { name: /Assigned contact/ }).click();
  await page.getByRole("button", { name: "Templates", exact: true }).click();
  const picker = page.getByRole("region", { name: "Approved WhatsApp templates" });
  const select = () => picker.getByRole("button", { name: /order_ready/ }).click();
  await select();

  const first = picker.getByRole("textbox", { name: "Variable 1" });
  const second = picker.getByRole("textbox", { name: "Variable 2" });
  const confirm = picker.getByRole("button", { name: "Confirm template send" });
  await expect(first).toBeFocused();
  await expect(confirm).toBeDisabled();
  await first.fill("Discard this");
  await picker.getByRole("button", { name: "Choose another" }).click();
  await select();
  await expect(first).toHaveValue("");

  await first.fill("  Sam  ");
  await second.fill("   ");
  await expect(confirm).toBeDisabled();
  await second.fill("WA-$&-42");
  await expect(picker.getByText("Hi Sam, order WA-$&-42 is ready. Thank you, Sam.")).toBeVisible();
  const quickReplies = picker.getByRole("list", { name: "Recipient quick replies" });
  await expect(quickReplies.getByRole("listitem")).toHaveText(["Confirm pickup", "Ask for help"]);
  await expect(quickReplies.getByRole("button")).toHaveCount(0);
  await second.press("Enter");
  expect(templateSends).toEqual([]);

  await confirm.click();
  await expect(first).toBeDisabled();
  await expect(picker.getByRole("button", { name: "Submitting…" })).toBeDisabled();
  await expect.poll(() => templateSends).toEqual([{ templateId: variableTemplate.id, bodyParams: ["Sam", "WA-$&-42"] }]);
  completeTemplateSend();
  await expect(page.getByText("Template submitted.")).toBeVisible();
  expect(templateSends).toHaveLength(1);
});

test("A number without an approved template shows the empty state", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { templateSends } = await mockInbox(page, baseURL!, "BUSINESS_ADMIN", "2025-11-09T12:01:00Z");
  await page.goto(`/inbox?number=${number.id}`);
  await page.getByRole("button", { name: /Support line contact/ }).click();
  await page.getByRole("button", { name: "Templates", exact: true }).click();
  await expect(page.getByText("No approved templates are available for this WhatsApp number.")).toBeVisible();
  const bounds = await page.getByRole("region", { name: "Approved WhatsApp templates" }).boundingBox();
  expect(bounds?.x).toBeGreaterThanOrEqual(0);
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(390);
  await expect(page.getByRole("button", { name: "Confirm template send" })).toHaveCount(0);
  expect(templateSends).toEqual([]);
});

test("Template picker explains a manual connection without treating it as an empty approved list or logging out", async ({ page, baseURL }) => {
  const { openedConvo, templateSends } = await mockInbox(page, baseURL!, "AGENT");
  const guidance = "Approved template sending requires a verified primary WhatsApp connection. Reconnect through Connect now in WhatsApp Settings, or ask your workspace admin. Saving a manual token does not complete this verification.";
  await page.route(`**/api/v1/conversations/${openedConvo.id}/approved-templates?explainUnavailable=1`, async route => {
    const headers = {
      "Access-Control-Allow-Origin": new URL(baseURL!).origin,
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
    };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    return route.fulfill({ status: 409, headers, json: { success: false, error: { code: "CONFLICT", message: guidance } } });
  });
  await page.goto("/agent/inbox");
  await page.getByRole("button", { name: /Assigned contact/ }).click();
  await page.getByRole("button", { name: "Templates", exact: true }).click();
  const picker = page.getByRole("region", { name: "Approved WhatsApp templates" });
  await expect(picker.getByRole("alert")).toHaveText(guidance);
  await expect(picker.getByText("No approved templates are available for this WhatsApp number.")).toHaveCount(0);
  await expect(picker.getByRole("button", { name: "Confirm template send" })).toHaveCount(0);
  await expect(page).toHaveURL(/\/agent\/inbox/);
  expect(templateSends).toEqual([]);
});

test("number removal leaves conversation history attached when the API declines it", async ({ page, baseURL }) => {
  const { numberDeleteAttempts } = await mockInbox(page, baseURL!);
  await page.goto("/whatsapp-settings");
  await page.getByText("Number settings", { exact: true }).click();
  const remove = page.getByRole("button", { name: "Remove", exact: true });

  page.once("dialog", async (dialog) => {
    expect(dialog.message()).toContain("only if it has no conversation history");
    await dialog.dismiss();
  });
  await remove.click();
  expect(numberDeleteAttempts()).toBe(0);

  page.once("dialog", (dialog) => dialog.accept());
  await remove.click();
  await expect(page.getByRole("alert").filter({ hasText: "This number has conversation history" })).toBeVisible();
  await expect(page.getByText("Support line", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Disable", exact: true })).toBeEnabled();
  expect(numberDeleteAttempts()).toBe(1);
});

test("Report this opens an editable diagnostic draft and submits only on demand", async ({ page, baseURL }) => {
  const { ticketWrites } = await mockInbox(page, baseURL!);
  await page.goto("/whatsapp-settings");
  const report = page.getByRole("link", { name: "Report this" });
  await expect(report).toHaveCount(0);
  await page.getByRole("button", { name: "Health check" }).click();
  await expect(page.getByText("Meta health is currently unavailable for this number.")).toBeVisible();
  await expect(page.getByText("Check business verification separately in Meta Business Settings.")).toBeVisible();
  await expect(report).toHaveAttribute("href", `/dashboard/support?numberHealthReport=${number.id}`);
  await report.click();

  const subject = page.getByRole("textbox", { name: "Subject" });
  const message = page.getByRole("textbox", { name: "Message", exact: true });
  await expect(subject).toHaveValue("WhatsApp number health");
  await expect(message).toHaveValue(`WhatsApp number reference: ${number.id}\n\n`);
  await expect(page.getByText("Existing ticket", { exact: true })).toBeVisible();
  expect(ticketWrites).toEqual([]);

  await subject.fill("WhatsApp delivery issue");
  const draft = `WhatsApp number reference: ${number.id}\nI cannot check delivery status.`;
  await message.fill(draft);
  expect(ticketWrites).toEqual([]);
  await expect(page.locator('[aria-label="AI drafting tools"]')).toHaveCSS("position", "static");
  await page.getByRole("button", { name: "Submit ticket" }).click();
  await expect(page.getByRole("heading", { name: "WhatsApp delivery issue" })).toBeVisible();
  expect(ticketWrites).toEqual([{ subject: "WhatsApp delivery issue", initialMessage: draft, priority: "MEDIUM" }]);
});

test("a raw Meta phone ID or unknown workspace number cannot prefill a support draft", async ({ page, baseURL }) => {
  const { ticketWrites } = await mockInbox(page, baseURL!);
  for (const id of [number.phoneNumberId, "ckv89xei00002siv2n7bfqwgg"]) {
    await page.goto(`/dashboard/support?numberHealthReport=${id}`);
    await expect(page.getByRole("alert").filter({ hasText: "This WhatsApp number is unavailable for a support report." })).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Subject" })).toHaveCount(0);
  }
  expect(ticketWrites).toEqual([]);
});

for (const [channel, contact] of [["INSTAGRAM", "Instagram customer"], ["FACEBOOK", "Messenger customer"]]) {
  test(`${channel} rejects unsupported attachments before upload and accepts an image`, async ({ page, baseURL }) => {
    const { audioUploads, socialSends } = await mockInbox(page, baseURL!);
    await page.goto(`/inbox?channel=${channel}`);
    await page.getByRole("button", { name: new RegExp(contact) }).click();
    const input = page.locator('input[type="file"]');
    await expect(input).toHaveAttribute("accept", "image/jpeg,image/png");
    await expect(page.getByRole("button", { name: "Attach", exact: true })).toHaveAttribute("title", "Attach a JPG or PNG image");
    await expect(page.getByRole("button", { name: "Record audio", exact: true })).toHaveCount(0);
    const composer = page.getByRole("textbox", { name: "Message", exact: true });
    await composer.fill("Keep this caption");
    for (const file of [{ name: "voice.ogg", mimeType: "audio/ogg" }, { name: "invoice.pdf", mimeType: "application/pdf" }]) {
      await input.setInputFiles({ ...file, buffer: Buffer.from("local unsupported fixture") });
      await expect(page.getByRole("alert").filter({ hasText: "This file was not uploaded or sent" })).toBeVisible();
      await expect(composer).toHaveValue("Keep this caption");
      expect(audioUploads).toEqual([]);
      expect(socialSends).toEqual([]);
    }
    await input.setInputFiles({ name: "photo.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==", "base64") });
    await expect.poll(() => socialSends).toEqual([{ body: "Keep this caption", mediaUrl: "https://example.test/uploaded-image.png", mediaType: "image" }]);
    expect(audioUploads).toHaveLength(1);
    await expect(composer).toHaveValue("");
  });
}

test("channel switches preserve a cancelled audio preview and discard it only after confirmation", async ({ page, baseURL }) => {
  const { audioUploads, audioSends } = await mockInbox(page, baseURL!);
  await page.addInitScript(() => {
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", { value: async () => {
      const audio = new AudioContext();
      const oscillator = audio.createOscillator();
      const stream = audio.createMediaStreamDestination();
      oscillator.connect(stream); oscillator.start(); await audio.resume();
      (window as Window & { testRecordingContext?: AudioContext }).testRecordingContext = audio;
      return stream.stream;
    } });
  });
  await page.goto(`/inbox?number=${number.id}`);
  await page.getByRole("button", { name: /Support line contact/ }).click();
  await page.getByRole("button", { name: "Record audio", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Recording audio" })).toBeVisible();
  await page.waitForFunction(() => ((window as Window & { testRecordingContext?: AudioContext }).testRecordingContext?.currentTime ?? 0) > 0.4);
  await page.getByRole("button", { name: "Stop recording", exact: true }).click();
  await expect(page.getByLabel("Audio recording preview")).toBeVisible();
  const channels = page.getByRole("combobox", { name: "Inbox channel", exact: true });
  page.once("dialog", dialog => dialog.dismiss());
  await openInboxFilters(page);
  await channels.selectOption("INSTAGRAM");
  await expect(channels).toHaveValue("WHATSAPP");
  await expect(page.getByLabel("Audio recording preview")).toBeVisible();
  page.once("dialog", dialog => dialog.accept());
  await channels.selectOption("INSTAGRAM");
  await expect(page.getByText("Instagram customer", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Audio recording preview")).toHaveCount(0);
  expect(audioUploads).toEqual([]);
  expect(audioSends).toEqual([]);
  await openInboxFilters(page);
  await channels.selectOption("WEBCHAT");
  await page.getByRole("button", { name: /Website visitor/ }).click();
  await expect(page.locator('input[type="file"]')).toHaveAttribute("accept", /application\/pdf/);
});


test("Inbox applies a saved scoped default without a URL and explicit All clears it", async ({ page, baseURL }) => {
  const { queries } = await mockInbox(page, baseURL!);
  await page.addInitScript(id => localStorage.setItem("nx-inbox-default-number:fixture:operator", id), number.id);
  await page.goto("/inbox");
  await expect.poll(() => queries.at(-1)?.get("wabaNumberId")).toBe(number.id);
  await page.getByRole("button", { name: "Edit filters", exact: true }).click();
  await expect(page.getByRole("combobox", { name: "WhatsApp number", exact: true })).toHaveValue(number.id);
  await page.goto("/inbox?channel=ALL");
  await expect.poll(() => queries.at(-1)?.has("wabaNumberId")).toBe(false);
});

test("A username customer can be asked for a phone number and blocked", async ({ page, baseURL }) => {
  const now = new Date().toISOString();
  const { openedConvo } = await mockInbox(page, baseURL!, "BUSINESS_ADMIN", now);
  Object.assign(openedConvo.contact, { phoneNumber: "whatsapp:IN.13491208655302741918", whatsappUsername: "asha.k" });
  const writes: Array<{ path: string; body: unknown }> = [];
  await page.route(/\/api\/v1\/conversations\/[^/]+\/(phone-request|block)$/, (route) => {
    const request = route.request();
    if (request.method() !== "OPTIONS") writes.push({ path: new URL(request.url()).pathname.split("/").pop()!, body: request.postDataJSON() });
    return route.fulfill({
      headers: { "Access-Control-Allow-Origin": new URL(baseURL!).origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "POST, PUT" },
      ...(request.method() === "OPTIONS" ? { status: 204 } : { json: { success: true, data: {} } }),
    });
  });
  page.on("dialog", (dialog) => void dialog.accept());
  await page.goto(`/inbox?number=${number.id}`);
  await page.getByRole("button", { name: /Support line contact/ }).click();
  await expect(page.getByText("@asha.k").first()).toBeVisible();
  await expect(page.getByText("IN.1349")).toHaveCount(0);
  await page.getByRole("button", { name: "Contact details", exact: true }).click();
  await page.getByRole("button", { name: "Ask for phone number", exact: true }).click();
  await expect.poll(() => writes.length).toBe(1);
  await page.getByRole("button", { name: "Block customer", exact: true }).click();
  await expect(page.getByRole("button", { name: "Unblock customer", exact: true })).toBeVisible();
  expect(writes).toEqual([
    { path: "phone-request", body: { body: expect.stringContaining("phone number") } },
    { path: "block", body: { blocked: true } },
  ]);
});

test("A Messenger contact Meta has not named yet never shows its raw ID", async ({ page, baseURL }) => {
  await mockInbox(page, baseURL!);
  const rawId = "facebook:1000000000001:2000000000002";
  await page.route("**/api/v1/conversations?*", route => route.request().method() !== "GET" ? route.fallback() : route.fulfill({
    headers: { "Access-Control-Allow-Origin": new URL(baseURL!).origin, "Access-Control-Allow-Credentials": "true" },
    json: { success: true, data: [{ ...conversation("facebook-thread", rawId, 1), channel: "FACEBOOK", contact: { id: "contact-raw", name: rawId, phoneNumber: rawId } }] },
  }));
  await page.goto("/inbox");
  const row = page.getByRole("button", { name: /Facebook Messenger account/ }).first();
  await expect(row).toBeVisible();
  await row.click();
  await expect(page.getByText("Facebook Messenger account").nth(1)).toBeVisible();
  await expect(page.locator("body")).not.toContainText("facebook:1000");
});
