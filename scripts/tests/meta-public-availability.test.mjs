import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import Module, { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import test from "node:test";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const require = createRequire(path.join(root, "package.json"));
const ts = require("typescript"), React = require("react");
const { createRoot } = require("react-dom/client");
const { renderToStaticMarkup } = require("react-dom/server");
const { JSDOM } = require("jsdom");
const lib = "apps/web/src/lib/", components = "apps/web/src/components/";
const flags = {
  whatsapp_signup: "NEXT_PUBLIC_META_WHATSAPP_SIGNUP_PUBLIC_ENABLED",
  social: "NEXT_PUBLIC_META_SOCIAL_PUBLIC_ENABLED",
  ads: "NEXT_PUBLIC_META_ADS_PUBLIC_ENABLED",
};
const box = ({ children }) => React.createElement("section", null, children);
const link = ({ href, children, ...props }) => React.createElement("a", { href, ...props }, children);

// Mount the real changed components, replacing only external app/provider edges.
// No Next build, server, user session, provider or production request is used.
function fixture(values = {}, url = "https://workspace.example.test/social", responses = {}) {
  for (const key of Object.values(flags)) delete process.env[key];
  for (const [workflow, value] of Object.entries(values)) process.env[flags[workflow]] = value;
  const dom = new JSDOM("<div id='app'></div>", { url });
  globalThis.window = dom.window; globalThis.document = dom.window.document;
  globalThis.HTMLElement = dom.window.HTMLElement;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  dom.window.HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  dom.window.HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
  const calls = [], cache = new Map();
  const isCurrent = () => true;
  const user = { id: "test-owner", tenantId: "test-workspace", role: "BUSINESS_ADMIN" };
  const api = {
    get: async url => {
      calls.push(["GET", url]);
      if (Object.hasOwn(responses, url)) return responses[url];
      if (url.endsWith("/readiness")) return { configured: true, metaAds: true };
      if (url.endsWith("/embedded-signup/config")) return { appId: "test-app", configId: "test-config" };
      if (url === "/api/v1/instagram/account") return { connected: false, hasAccessToken: false };
      if (url === "/api/v1/social/accounts") return [];
      if (url === "/api/v1/whatsapp/config") return { wabaId: null, phoneNumberId: null, hasAccessToken: false };
      if (url.includes("/attempts/")) return { status: "SELECT_ASSET", platform: "INSTAGRAM", assets: [{ id: "test-asset", name: "Test", pageId: "test-page", pageName: "Test Page" }] };
      return null;
    },
    post: async url => { calls.push(["POST", url]); throw new Error("Provider edge is blocked in this test"); },
  };
  const mocks = new Map([
    [lib + "apiBase.ts", { resolveApiBase: () => "https://api.example.test" }],
    [lib + "api.ts", { api, AUTH_TOKEN_CHANGED_EVENT: "test-session-change", ApiClientError: class extends Error {}, captureBrowserSession: () => ({}), assertBrowserSessionCurrent() {}, browserSessionIsCurrent: isCurrent }],
    [lib + "metaEmbeddedSignup.ts", { loadMetaSignupSdk: async () => { calls.push(["SDK", "load"]); return {}; }, launchMetaEmbeddedSignup: async () => { calls.push(["SDK", "launch"]); return {}; } }],
    ["apps/web/src/hooks/useScopedUiSession.ts", { useScopedUiSession: () => ({ isCurrent, invalidated: false }) }],
    ["apps/web/src/hooks/useAuth.ts", { useAuth: () => ({ user, features: {}, loading: false }) }],
    ["apps/web/src/hooks/useCustomerTextAi.ts", { useCustomerTextAi: () => ({ available: false, retry() {} }) }],
    [components + "DashboardShell.tsx", { DashboardShell: box }],
    [components + "WabaNumbersPanel.tsx", { WabaNumbersPanel: () => null }],
    [components + "ActionRequiredNotice.tsx", { ActionRequiredNotice: box }],
    [components + "CustomerAiSetupNotice.tsx", { CustomerAiSetupNotice: () => null }],
    [components + "marketing/v3/brandIcons.tsx", { BrandIcon: () => null }],
    ["apps/web/app/meta-ads/MetaAdsOverview.tsx", { MetaAdsOverview: () => null }],
    ["apps/web/app/meta-ads/MetaAdsDailyTrend.tsx", { MetaAdsDailyTrend: () => null }],
    [components + "marketing/v3/PixelArt.tsx", { PixelArt: () => null }],
    [components + "marketing/v3/HubOrbit.tsx", { HubOrbit: ({ label }) => React.createElement("div", { role: "img", "aria-label": label }) }],
    [components + "marketing/v3/LandingHeader.tsx", { LandingHeader: () => null }],
    [components + "marketing/v3/LandingMotion.tsx", { LandingMotion: () => null }],
    [components + "marketing/v3/PricingCards.tsx", { PricingCards: () => null }],
    [components + "marketing/v2/Reveal.tsx", { Reveal: box }],
    [components + "marketing/v3/Faq.tsx", { Faq: ({ items }) => React.createElement("div", null, items.map(item => React.createElement("p", { key: item.q }, item.a))) }],
    [components + "marketing/v3/SiteChrome.tsx", { SITE_LINKS: [], SiteFooter: () => null, SalesChatButton: () => null }],
  ]);
  function load(relative) {
    const filename = path.resolve(root, relative);
    const name = path.relative(root, filename);
    if (mocks.has(name)) return mocks.get(name);
    if (cache.has(filename)) return cache.get(filename).exports;
    const mod = new Module(filename); cache.set(filename, mod); mod.paths = Module._nodeModulePaths(path.dirname(filename));
    mod.require = spec => {
      if (spec === "next/link") return link;
      if (spec === "next/image") return () => null;
      if (spec === "@nexaflow/shared") return { Permissions: { META_ADS_VIEW: "view", META_ADS_MANAGE: "manage", AI_PROVIDER_MANAGE: "ai", FLOW_PUBLISH: "flow", AI_AGENT_MANAGE: "ai-agent", TEAM_MANAGE: "team", WABA_CONFIGURE: "waba", SOCIAL_MANAGE: "social", CONVERSATION_READ: "read" }, RolePermissions: { BUSINESS_ADMIN: ["view", "manage", "ai", "flow", "ai-agent", "team", "waba", "social", "read"] } };
      if (spec.endsWith(".css")) return new Proxy({}, { get: (_target, name) => name === "__esModule" ? false : String(name) });
      if (!spec.startsWith(".")) return createRequire(filename)(spec);
      const candidate = path.resolve(path.dirname(filename), spec);
      const resolved = [candidate, candidate + ".ts", candidate + ".tsx", path.join(candidate, "index.ts")].find(file => fs.existsSync(file) && fs.statSync(file).isFile());
      assert.ok(resolved, `Local import exists: ${spec}`);
      return load(path.relative(root, resolved));
    };
    mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText, filename);
    return mod.exports;
  }
  let mounted;
  return {
    load, calls, document: dom.window.document,
    async mount(Component, props = {}) { await React.act(async () => { mounted = createRoot(document.querySelector("#app")); mounted.render(React.createElement(Component, props)); }); },
    async click(element) { assert.ok(element); await React.act(async () => element.click()); },
    async close() { if (mounted) await React.act(async () => mounted.unmount()); dom.window.close(); },
  };
}

test("pending social keeps both public Connect controls disabled without readiness/start traffic", async () => {
  const f = fixture({ social: "false" });
  try {
    await f.mount(f.load(components + "MetaPublishingConnect.tsx").MetaPublishingConnect, { platforms: ["FACEBOOK", "INSTAGRAM"], returnTo: "social", onConnected: async () => {} });
    assert.match(document.body.textContent, /Coming soon — Meta approval pending/);
    const buttons = [...document.querySelectorAll("button")];
    assert.equal(buttons.filter(button => button.disabled && /Coming soon/.test(button.textContent)).length, 2);
    for (const button of buttons) await f.click(button);
    assert.deepEqual(f.calls, []);
  } finally { await f.close(); }
});

test("unset rollout flags retain the configured Meta publishing flow", async () => {
  const f = fixture();
  try {
    await f.mount(f.load(components + "MetaPublishingConnect.tsx").MetaPublishingConnect, { platforms: ["FACEBOOK"], returnTo: "social", onConnected: async () => {} });
    assert.equal(document.querySelector("button").disabled, false);
    assert.match(document.querySelector("button").textContent, /Connect Facebook now/);
    assert.deepEqual(f.calls, [["GET", "/api/v1/social/meta/oauth/readiness"]]);
  } finally { await f.close(); }
});

test("an already-issued Meta asset selection remains readable while new connects are paused", async () => {
  const f = fixture({ social: "false" }, `https://workspace.example.test/social?metaConnect=${"a".repeat(43)}`);
  try {
    await f.mount(f.load(components + "MetaPublishingConnect.tsx").MetaPublishingConnect, { platforms: ["INSTAGRAM"], returnTo: "social", onConnected: async () => {} });
    assert.match(document.body.textContent, /Test Page/);
    assert.equal(document.querySelector("select").disabled, false);
    assert.ok(f.calls.every(([, url]) => url.includes("/attempts/")));
  } finally { await f.close(); }
});

test("legacy false WhatsApp rollout flag no longer blocks extra-number preparation", async () => {
  const f = fixture({ whatsapp_signup: "false" });
  try {
    await f.mount(f.load(components + "numbers/SecondaryNumberSignup.tsx").SecondaryNumberSignup, { onConnected() {} });
    const add = document.querySelector("button"); assert.equal(add.disabled, false); await f.click(add);
    assert.ok(document.querySelector("dialog[open]"));
    assert.doesNotMatch(document.body.textContent, /Coming soon|Meta approval pending/);
    assert.ok([...document.querySelectorAll("dialog button")].some(button => !button.disabled && button.textContent === "Continue with Meta"));
    assert.ok([...document.querySelectorAll("a")].some(link => link.textContent === "Open manual number setup"));
    assert.deepEqual(f.calls, [["GET", "/api/v1/whatsapp/embedded-signup/config"], ["SDK", "load"]]);
  } finally { await f.close(); }
});

test("legacy false WhatsApp rollout flag no longer blocks extra-number refresh", async () => {
  const f = fixture({ whatsapp_signup: "false" });
  try {
    await f.mount(f.load(components + "numbers/SecondaryNumberSignup.tsx").SecondaryNumberSignup, { numberId: "test-secondary", onConnected() {} });
    assert.equal(document.querySelector("button").disabled, false);
    assert.match(document.body.textContent, /Refresh Meta connection/);
    assert.doesNotMatch(document.body.textContent, /Coming soon|Meta approval pending/);
    assert.deepEqual(f.calls, [["GET", "/api/v1/whatsapp/embedded-signup/config"], ["SDK", "load"]]);
  } finally { await f.close(); }
});

test("legacy WhatsApp signup still loads its existing configuration and SDK", async () => {
  const f = fixture();
  try {
    await f.mount(f.load(components + "numbers/SecondaryNumberSignup.tsx").SecondaryNumberSignup, { numberId: "test-secondary", onConnected() {} });
    assert.equal(document.querySelector("button").disabled, false);
    assert.deepEqual(f.calls, [["GET", "/api/v1/whatsapp/embedded-signup/config"], ["SDK", "load"]]);
  } finally { await f.close(); }
});

test("primary WhatsApp setup prepares Meta while the legacy rollout flag remains false", async () => {
  const f = fixture({ whatsapp_signup: "false" });
  try {
    await f.mount(f.load("apps/web/app/whatsapp-settings/page.tsx").default);
    assert.doesNotMatch(document.body.textContent, /Coming soon|Meta approval pending/);
    assert.ok([...document.querySelectorAll("button")].some(button => button.textContent === "Connect with Meta" && !button.disabled));
    assert.match(document.body.textContent, /Advanced manual connection/);
    assert.ok(f.calls.some(([, url]) => url === "/api/v1/whatsapp/embedded-signup/config"));
    assert.ok(f.calls.some(([method]) => method === "SDK"));
    assert.ok(f.calls.every(([method]) => method !== "POST"));
  } finally { await f.close(); }
});

test("pending Ads disables OAuth only and retains the manual connection form", async () => {
  const f = fixture({ ads: "false" });
  try {
    await f.mount(f.load("apps/web/app/meta-ads/page.tsx").default);
    assert.match(document.body.textContent, /Coming soon — Meta approval pending/);
    await f.click([...document.querySelectorAll("button")].find(button => button.textContent === "Connect ad account"));
    assert.ok([...document.querySelectorAll("button")].some(button => button.textContent === "Coming soon" && button.disabled));
    assert.match(document.body.textContent, /Manual fallback/);
    assert.ok(document.querySelector("textarea"));
    assert.ok(f.calls.every(([, url]) => url !== "/api/v1/ads-oauth/readiness"));
    assert.ok(f.calls.every(([method]) => method !== "POST"));
  } finally { await f.close(); }
});

test("WhatsApp-first public landing removes deferred Meta social/Ads promotions and keeps core workflows", async () => {
  const f = fixture({ social: "false", ads: "false" });
  try {
    const html = renderToStaticMarkup(React.createElement(f.load(components + "marketing/v3/LandingPage.tsx").LandingPage));
    assert.doesNotMatch(html, /Instagram|Messenger|Facebook|Click-to-WhatsApp ads|Ads report|Post scheduling/);
    assert.match(html, /WhatsApp/); assert.match(html, /Campaigns/); assert.match(html, /Website chat/);
    const navigation = f.load(components + "marketing/v3/publicNavigation.ts").PUBLIC_NAVIGATION;
    assert.doesNotMatch(JSON.stringify(navigation), /Instagram|Messenger|Facebook|Meta ads|\/features\/social|\/features\/comment-to-dm/i);
    const cards = renderToStaticMarkup(React.createElement(f.load(components + "marketing/PublicChannelCapabilities.tsx").PublicChannelCapabilities));
    assert.doesNotMatch(cards, /Instagram|Messenger|Facebook/); assert.match(cards, /WhatsApp/);
  } finally { await f.close(); }
});

test("legacy landing promotion remains available when no rollout switch is configured", async () => {
  const f = fixture();
  try {
    const content = f.load(components + "marketing/v3/content.ts");
    assert.ok(content.CHANNEL_STRIP.some(channel => channel.label === "Instagram"));
    assert.ok(content.CHANNEL_STRIP.some(channel => channel.label === "Click-to-WhatsApp ads"));
    assert.ok(f.load(components + "marketing/v2/landingContent.ts").STORIES.some(story => story.id === "social"));
  } finally { await f.close(); }
});

test("legacy WhatsApp rollout flag does not change social or Ads availability", async () => {
  const f = fixture({ whatsapp_signup: "false" });
  try {
    const availability = f.load(lib + "metaPublicAvailability.ts");
    assert.equal(availability.isMetaPublicConnectPaused("whatsapp_signup"), true);
    assert.equal(availability.isMetaPublicConnectPaused("social"), false);
    assert.equal(availability.isMetaPublicConnectPaused("ads"), false);
  } finally { await f.close(); }
});


test("deferred Meta route discovery leaves core WhatsApp and independent provider routes visible", async () => {
  const f = fixture({ social: "false", ads: "false" });
  try {
    const { isMetaPublicRouteVisible } = f.load(lib + "metaPublicAvailability.ts");
    for (const href of ["/instagram", "/instagram?view=account", "/instagram/chatbots/example", "/meta-ads", "/meta-ads/insights", "/whatsapp-ads/setup"]) assert.equal(isMetaPublicRouteVisible(href), false, href);
    for (const href of ["/whatsapp-settings", "/whatsapp-numbers", "/dashboard/templates", "/dashboard/campaigns", "/inbox", "/social", "/youtube", "/google-ads", "/sms", "/email-marketing", "/admin/platform-settings"]) assert.equal(isMetaPublicRouteVisible(href), true, href);
  } finally { await f.close(); }
});

test("Inbox choice projection hides deferred discovery without mutating history access or losing a selected channel", async () => {
  const f = fixture({ social: "false" });
  try {
    const { visibleMetaInboxChannels } = f.load(lib + "metaPublicAvailability.ts");
    const original = ["WHATSAPP", "INSTAGRAM", "FACEBOOK", "WEBCHAT", "TELEGRAM"];
    assert.deepEqual(visibleMetaInboxChannels(original, "ALL"), ["WHATSAPP", "WEBCHAT", "TELEGRAM"]);
    assert.deepEqual(visibleMetaInboxChannels(original, "INSTAGRAM"), ["WHATSAPP", "INSTAGRAM", "WEBCHAT", "TELEGRAM"]);
    assert.deepEqual(original, ["WHATSAPP", "INSTAGRAM", "FACEBOOK", "WEBCHAT", "TELEGRAM"]);
  } finally { await f.close(); }
});

test("automation navigation hides deferred Instagram features and retains the WhatsApp visual builder", async () => {
  const f = fixture({ social: "false" });
  try {
    const html = renderToStaticMarkup(React.createElement(f.load(components + "AutomationChannelsNav.tsx").AutomationChannelsNav, { current: "/chatbot", role: "BUSINESS_ADMIN" }));
    assert.doesNotMatch(html, /Instagram chatbot|Comment to DM|href="\/instagram/);
    assert.match(html, /Visual chatbots/); assert.match(html, /AI agents/);
  } finally { await f.close(); }
});

test("Connected channels hides new deferred Meta gateways while keeping WhatsApp and independent tools", async () => {
  const f = fixture({ whatsapp_signup: "false", social: "false", ads: "false" });
  try {
    await f.mount(f.load("apps/web/app/channels/page.tsx").default);
    assert.doesNotMatch([...document.querySelectorAll("h3")].map(heading => heading.textContent).join("|"), /Instagram DMs|Facebook Messenger|Facebook & Instagram Ads/);
    assert.ok([...document.querySelectorAll("h3")].some(heading => heading.textContent === "WhatsApp"));
    assert.ok(document.querySelector('a[href="/youtube"]'));
    assert.match(document.body.textContent, /Meta sign-in is configured/);
    assert.ok(f.calls.some(([, url]) => url === "/api/v1/whatsapp/embedded-signup/config"));
    assert.doesNotMatch(document.querySelector('section[aria-labelledby="whatsapp-heading"]').textContent, /Meta approval pending|Coming soon/);
  } finally { await f.close(); }
});

test("an account with early access can connect Messenger while the public stays paused", async () => {
  const f = fixture({ social: "false", ads: "false" });
  try {
    await f.mount(f.load(components + "MetaPublishingConnect.tsx").MetaPublishingConnect, { platforms: ["FACEBOOK"], purpose: "inbox", returnTo: "channels", preview: true, onConnected: async () => {} });
    const connect = [...document.querySelectorAll("button")].find(button => /Messenger/.test(button.textContent));
    assert.ok(connect);
    assert.equal(connect.disabled, false);
    assert.doesNotMatch(document.body.textContent, /Coming soon/);
  } finally { await f.close(); }
});

test("Connected channels still shows a saved Meta account for history/connection review", async () => {
  const f = fixture({ social: "false", ads: "false" }, undefined, { "/api/v1/instagram/account": { connected: true, hasAccessToken: true, igUserId: "test-account", username: "test-account" } });
  try {
    await f.mount(f.load("apps/web/app/channels/page.tsx").default);
    assert.match(document.body.textContent, /Instagram DMs/);
    assert.ok(document.querySelector('a[href="/instagram?view=account"]'));
    assert.match(document.body.textContent, /Settings saved/);
  } finally { await f.close(); }
});


test("Connected channels keeps real missing WhatsApp config guidance despite legacy false flag", async () => {
  const f = fixture({ whatsapp_signup: "false", social: "false", ads: "false" }, undefined, { "/api/v1/whatsapp/embedded-signup/config": null });
  try {
    await f.mount(f.load("apps/web/app/channels/page.tsx").default);
    assert.match(document.body.textContent, /Meta sign-in is not configured by the platform operator/);
    assert.doesNotMatch(document.querySelector('section[aria-labelledby="whatsapp-heading"]').textContent, /Meta approval pending|Coming soon/);
    assert.ok(document.querySelector('a[href="/whatsapp-settings"]'));
  } finally { await f.close(); }
});
