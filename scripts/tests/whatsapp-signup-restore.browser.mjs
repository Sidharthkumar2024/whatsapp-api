import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const require = createRequire(path.join(root, "package.json"));
const { build } = require("esbuild");
const { chromium } = require("@playwright/test");
const out = path.join(root, "outputs/whatsapp-signup-restore-2026-12-12");
const owned = ["apps/web/src/hooks/useMetaSignupSetup.ts", "apps/web/app/whatsapp-settings/page.tsx", "apps/web/src/components/numbers/SecondaryNumberSignup.tsx"];
const sdk = `window.FB={init(value){window.inits.push(value)},login(callback,options){if(window.mode==='popup-error')throw Error('fixture launch detail');window.logins.push({callback,options,activated:navigator.userActivation.isActive})}};`;
const apiMock = `
export class ApiClientError extends Error {}
export const captureBrowserSession=()=>window.fixtureSession;
export function assertBrowserSessionCurrent(value){if(value!==window.fixtureSession)throw Error('The browser account changed.');}
export const api={
 async get(url,options={}){
  window.requests.push({url,method:'GET'});
  if(url==='/api/v1/whatsapp/embedded-signup/config'){
   window.configReads++;
   if(window.mode==='config-error'&&window.configReads===1)throw Error('fixture network failure');
   if(window.mode==='missing-config')return {appId:'fixture-app'};
   if(window.mode==='no-config')return null;
   if(window.mode==='config-deferred'&&window.configReads===1)return new Promise(resolve=>window.releaseConfig=()=>resolve({appId:'fixture-app',configId:'old-config'}));
   return {appId:'fixture-app',configId:'fixture-config'};
  }
  if(url==='/api/v1/whatsapp/config')return {wabaId:window.saved?'10001':null,phoneNumberId:window.saved?'20001':null,hasAccessToken:false,metaBillingDirect:false};
  return null;
 },
 async post(url,data,options={}){
  if(!/^\\/api\\/v1\\/whatsapp\\/(embedded-signup(?:\\/reconnect)?|numbers\\/(?:extra%2Fnumber\\/)?embedded-signup)$/.test(url))throw Error('Unexpected fixture write: '+url);
  window.writes.push({url,data});
  if(window.mode==='save-error')throw new ApiClientError('Fixture permission denied.');
  if(window.mode==='hold-save')await new Promise(resolve=>window.releaseSave=resolve);
  return {id:'fixture-secondary',webhookSubscribed:true};
 },
 patch(){throw Error('Manual configuration is outside this fixture.');}
};`;
const authMock = `
const user=window.fixtureRole==='BUSINESS_ADMIN'?{id:'fixture-owner',tenantId:'fixture-workspace',role:'BUSINESS_ADMIN',name:'Fixture',email:'owner@example.test'}:null;
export const useAuth=options=>{window.authOptions=options;return {user,features:{},loading:false,signOut(){}}};`;
const entry = `
import React from 'react';import {createRoot} from 'react-dom/client';
import Settings from './apps/web/app/whatsapp-settings/page';
import {SecondaryNumberSignup} from './apps/web/src/components/numbers/SecondaryNumberSignup';
import {MetaPublishingConnect} from './apps/web/src/components/MetaPublishingConnect';
import {useMetaSignupSetup} from './apps/web/src/hooks/useMetaSignupSetup';
function Probe(props){const {setup,error,retry}=useMetaSignupSetup(props.enabled,props.scope);return <section><div id="hook" data-config={setup?.configId??''}>{setup===undefined?'loading':setup===null?'unavailable':'ready'}{error}</div><button onClick={retry}>Retry hook</button></section>}
const app=createRoot(document.getElementById('root'));
window.renderProbe=(scope,enabled=true)=>app.render(<Probe scope={scope} enabled={enabled}/>);
window.unmount=()=>app.unmount();
const view=window.view;
if(view==='hook')window.renderProbe('first',window.mode!=='hook-disabled');
else if(view==='social')app.render(<MetaPublishingConnect platforms={['FACEBOOK','INSTAGRAM']} returnTo="social" onConnected={async()=>{}}/>);
else if(view.startsWith('secondary'))app.render(<SecondaryNumberSignup triggerLabel="Add number" numberId={view==='secondary-refresh'?'extra/number':undefined} disabled={window.mode==='disabled'} onConnected={()=>window.callbacks++}/>);
else app.render(<Settings/>);`;
const bundles = {};
for (const state of ["before", "after"]) {
  const result = await build({ stdin: { contents: entry, loader: "tsx", resolveDir: root }, bundle: true, write: false, format: "iife", platform: "browser", jsx: "automatic", define: {
    "process.env.NODE_ENV": '"test"',
    "process.env.NEXT_PUBLIC_META_WHATSAPP_SIGNUP_PUBLIC_ENABLED": '"false"',
    "process.env.NEXT_PUBLIC_META_SOCIAL_PUBLIC_ENABLED": '"false"',
    "process.env.NEXT_PUBLIC_META_ADS_PUBLIC_ENABLED": '"false"',
  }, plugins: [{ name: "controlled-edges", setup(b) {
    b.onLoad({ filter: /\.(ts|tsx)$/ }, args => {
      const relative = path.relative(root, args.path);
      if (owned.includes(relative)) return { contents: fs.readFileSync(path.join(out, state, relative), "utf8"), loader: relative.endsWith("tsx") ? "tsx" : "ts" };
    });
    b.onResolve({ filter: /\/lib\/api$/ }, () => ({ path: "api", namespace: "fixture" }));
    b.onResolve({ filter: /\/hooks\/useAuth$/ }, () => ({ path: "auth", namespace: "fixture" }));
    b.onResolve({ filter: /\/(DashboardShell|WabaNumbersPanel|ActionRequiredNotice)$/ }, args => ({ path: path.basename(args.path), namespace: "fixture" }));
    b.onResolve({ filter: /\/hooks\/useScopedUiSession$/ }, () => ({ path: "scope", namespace: "fixture" }));
    b.onResolve({ filter: /marketing\/v3\/brandIcons$/ }, () => ({ path: "brand", namespace: "fixture" }));
    b.onResolve({ filter: /^next\/link$/ }, () => ({ path: "link", namespace: "fixture" }));
    b.onLoad({ filter: /.*/, namespace: "fixture" }, args => ({ contents: args.path === "api" ? apiMock : args.path === "auth" ? authMock
      : args.path === "scope" ? "export const useScopedUiSession=()=>({isCurrent:()=>true,invalidated:false});"
        : args.path === "brand" ? "export const BrandIcon=()=>null;"
          : args.path === "WabaNumbersPanel" ? "export const WabaNumbersPanel=()=>null;"
            : args.path === "link" ? "import React from 'react';export default function Link(props){return React.createElement('a',props,props.children)}"
              : `import React from 'react';export const ${args.path}=({children})=>React.createElement('section',null,children);`, loader: "js", resolveDir: root }));
  } }] });
  bundles[state] = result.outputFiles[0].text;
}
const server = http.createServer((req, res) => {
  const u = new URL(req.url, "http://fixture.test"), state = u.pathname === "/before" ? "before" : "after";
  const view = u.searchParams.get("view") ?? "primary", mode = u.searchParams.get("mode") ?? "";
  const init = `window.view=${JSON.stringify(view)};window.mode=${JSON.stringify(mode)};window.fixtureRole=${JSON.stringify(u.searchParams.get("role") ?? "BUSINESS_ADMIN")};window.saved=${view === "reconnect" || view === "full"};window.requests=[];window.writes=[];window.logins=[];window.inits=[];window.callbacks=0;window.configReads=0;window.fixtureSession='first';`;
  res.setHeader("Content-Type", "text/html");
  res.end('<div id="root"></div><script>' + init + (!mode.startsWith("sdk-") ? sdk : "") + '</script><script>' + bundles[state].replaceAll("</script", "<\\/script") + "</script>");
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const origin = "http://127.0.0.1:" + server.address().port;
const browser = await chromium.launch({ headless: true });
const results = [];
async function fixture(view = "primary", mode = "", state = "after", role = "BUSINESS_ADMIN") {
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  const errors = []; let pending, sdkRequests = 0;
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/*", async route => {
    const url = route.request().url();
    if (url === "https://connect.facebook.net/en_US/sdk.js") {
      sdkRequests++;
      if (mode === "sdk-error" && sdkRequests === 1) return route.abort();
      if (mode === "sdk-deferred") { pending = route; return; }
      if (mode === "sdk-bootstrap") return route.fulfill({ contentType: "text/javascript", body: `window.FB={__buffer:{calls:[]},init(){},login(...x){this.__buffer.calls.push(x)}};const s=document.createElement('script');s.src='https://connect.facebook.net/en_US/bundle/sdk.js/';document.head.appendChild(s);` });
      return route.fulfill({ contentType: "text/javascript", body: sdk });
    }
    if (url === "https://connect.facebook.net/en_US/bundle/sdk.js/") { pending = route; return; }
    if (new URL(url).origin !== origin) return route.abort();
    return route.continue();
  });
  if (mode === "clock") await page.clock.install();
  await page.goto(`${origin}/${state}?${new URLSearchParams({ view, mode, role })}`, { waitUntil: "domcontentloaded" });
  const button = () => page.getByRole("button", { name: view === "reconnect" ? "Reconnect primary number" : view === "full" ? "Open full Meta setup" : view === "secondary-refresh" ? "Refresh Meta connection" : view === "secondary-add" ? "Continue with Meta" : "Connect with Meta", exact: true });
  return { page, errors, button, async open() {
    if (view === "secondary-add") await page.getByRole("button", { name: "Add number", exact: true }).click();
    if (view === "full") await page.evaluate(() => document.querySelectorAll("details").forEach(item => { item.open = true; }));
  }, async releaseSdk() { await page.waitForFunction(() => document.querySelector('script[src*="connect.facebook.net"]')); await pending.fulfill({ contentType: "text/javascript", body: sdk + ";window.fbAsyncInit?.();" }); }, async close() { assert.deepEqual(errors, []); await page.close(); } };
}
async function finish(page, assets = { wabaId: "10001", phoneNumberId: "20001" }, index = -1, event = "FINISH") {
  await page.evaluate(({ assets, index, event }) => {
    const login = window.logins.at(index); if (!login) throw Error("SDK login not started");
    window.dispatchEvent(new MessageEvent("message", { origin: "https://www.facebook.com", data: { type: "WA_EMBEDDED_SIGNUP", event, data: { waba_id: assets.wabaId, phone_number_id: assets.phoneNumberId } } }));
    if (event === "FINISH") login.callback({ authResponse: { code: "fixture-code" } });
  }, { assets, index, event });
}
async function check(name, action) { await action(); results.push({ name, passed: true }); console.log("PASS " + name); }
try {
  await check("before snapshot reproduces false-flag approval pause", async () => {
    const f = await fixture("secondary-refresh", "", "before");
    await f.page.getByRole("button", { name: "Meta connection · Coming soon" }).waitFor();
    assert.equal(await f.page.getByRole("button").first().isDisabled(), true);
    assert.deepEqual(await f.page.evaluate(() => [window.requests, window.logins, window.writes]), [[], [], []]); await f.close();
  });
  for (const view of ["primary", "reconnect", "full", "secondary-add", "secondary-refresh"]) await check(view + " prepares and invokes SDK under trusted activation despite all false flags", async () => {
    const f = await fixture(view); await f.open(); await f.button().waitFor();
    await f.page.waitForFunction(() => window.inits.length === 1); assert.equal(await f.button().isEnabled(), true);
    assert.deepEqual(await f.page.evaluate(() => [window.logins.length, window.writes.length]), [0, 0]);
    assert.doesNotMatch(await f.page.locator("#root").textContent(), /Coming soon|Meta approval pending/);
    await f.button().click(); assert.deepEqual(await f.page.evaluate(() => window.logins.map(row => row.activated)), [true]);
    assert.deepEqual(await f.page.evaluate(() => window.logins[0].options.config_id), "fixture-config");
    await finish(f.page); await f.page.waitForFunction(() => window.writes.length === 1);
    const expected = view === "reconnect" ? "/api/v1/whatsapp/embedded-signup/reconnect" : view === "secondary-add" ? "/api/v1/whatsapp/numbers/embedded-signup" : view === "secondary-refresh" ? "/api/v1/whatsapp/numbers/extra%2Fnumber/embedded-signup" : "/api/v1/whatsapp/embedded-signup";
    assert.equal(await f.page.evaluate(() => window.writes[0].url), expected); await f.close();
  });
  for (const mode of ["sdk-deferred", "sdk-bootstrap"]) await check(mode + " cannot enable Connect until actual SDK replaces loading/stub", async () => {
    const f = await fixture("primary", mode); await f.button().waitFor(); assert.equal(await f.button().isDisabled(), true);
    await f.releaseSdk(); await f.page.waitForFunction(() => window.inits.length === 1); await f.button().click();
    assert.deepEqual(await f.page.evaluate(() => window.logins.map(row => row.activated)), [true]); await finish(f.page, undefined, -1, "CANCEL"); await f.close();
  });
  for (const mode of ["no-config", "missing-config"]) await check(mode + " preserves real setup guidance/manual path", async () => {
    const f = await fixture("secondary-add", mode); await f.open(); await f.page.getByText(/Meta sign-in needs platform setup/).waitFor();
    assert.equal(await f.button().isDisabled(), true); assert.equal(await f.page.getByRole("link", { name: "Open manual number setup" }).count(), 1);
    assert.deepEqual(await f.page.evaluate(() => [window.inits.length, window.logins.length, window.writes.length]), [0, 0, 0]); await f.close();
  });
  for (const mode of ["config-error", "sdk-error"]) await check(mode + " retries preparation without auto-launch", async () => {
    const f = await fixture("primary", mode); await f.page.getByRole("button", { name: "Retry loading Meta sign-in" }).click();
    await f.page.waitForFunction(() => window.inits.length === 1); assert.equal(await f.button().isEnabled(), true);
    assert.deepEqual(await f.page.evaluate(() => [window.logins.length, window.writes.length]), [0, 0]); await f.close();
  });
  await check("waiting cancellation ignores late completion and allows retry", async () => {
    const f = await fixture("primary", "clock"); await f.page.waitForFunction(() => window.inits.length === 1); await f.button().click(); await f.page.clock.runFor(8001);
    await f.page.getByText(/If Meta did not open/).waitFor(); await f.page.getByRole("button", { name: "Cancel Meta setup" }).click(); await finish(f.page, undefined, 0);
    assert.deepEqual(await f.page.evaluate(() => window.writes), []); await f.button().click(); await finish(f.page, undefined, -1, "ERROR");
    await f.page.getByText("Meta could not complete WhatsApp setup. Try again.").waitFor(); assert.equal(await f.button().isEnabled(), true); await f.close();
  });
  for (const assets of [{ wabaId: "other", phoneNumberId: "20001" }, { wabaId: "10001", phoneNumberId: "other" }]) await check("primary reconnect rejects wrong " + (assets.wabaId === "other" ? "WABA" : "phone"), async () => {
    const f = await fixture("reconnect"); await f.page.waitForFunction(() => window.inits.length === 1); await f.button().click(); await finish(f.page, assets);
    await f.page.getByText(/Choose the saved primary WhatsApp account and phone number/).waitFor(); assert.deepEqual(await f.page.evaluate(() => window.writes), []); await f.close();
  });
  await check("held save hides cancel and duplicate completions do not write twice", async () => {
    const f = await fixture("primary", "hold-save"); await f.page.waitForFunction(() => window.inits.length === 1); await f.button().click(); await finish(f.page); await f.page.waitForFunction(() => window.writes.length === 1);
    assert.equal(await f.page.getByRole("button", { name: "Cancel Meta setup" }).count(), 0); await finish(f.page);
    assert.equal(await f.page.evaluate(() => window.writes.length), 1); await f.page.evaluate(() => window.releaseSave()); await f.close();
  });
  for (const view of ["secondary-add", "secondary-refresh"]) await check(view + " preserves caller capacity/disabled guard", async () => {
    const f = await fixture(view, "disabled"); await f.page.waitForFunction(() => window.inits.length === 1);
    assert.equal(await f.page.getByRole("button").first().isDisabled(), true); assert.deepEqual(await f.page.evaluate(() => [window.logins, window.writes]), [[], []]); await f.close();
  });
  await check("non-admin primary entry retains auth role contract and never prepares SDK", async () => {
    const f = await fixture("primary", "", "after", "TEAM_LEAD"); await f.page.waitForFunction(() => Boolean(window.authOptions));
    assert.deepEqual(await f.page.evaluate(() => window.authOptions.roles), ["BUSINESS_ADMIN"]); assert.deepEqual(await f.page.evaluate(() => [window.requests, window.logins, window.writes]), [[], [], []]); await f.close();
  });
  await check("account replacement cannot save an old primary authorization", async () => {
    const f = await fixture("primary"); await f.page.waitForFunction(() => window.inits.length === 1); await f.button().click(); await f.page.evaluate(() => { window.fixtureSession = "replacement"; }); await finish(f.page);
    await f.page.getByText("The browser account changed.").waitFor(); assert.deepEqual(await f.page.evaluate(() => window.writes), []); await f.close();
  });
  await check("scope replacement cancels pending config rather than reviving stale setup", async () => {
    const f = await fixture("hook", "config-deferred"); await f.page.waitForFunction(() => Boolean(window.releaseConfig));
    await f.page.evaluate(() => window.renderProbe("second")); await f.page.waitForFunction(() => document.querySelector('#hook').dataset.config === 'fixture-config');
    await f.page.evaluate(() => window.releaseConfig()); await f.page.waitForTimeout(50); assert.equal(await f.page.locator("#hook").getAttribute("data-config"), "fixture-config"); await f.close();
  });
  await check("unmounted pending signup cannot save late callback", async () => {
    const f = await fixture("secondary-refresh"); await f.page.waitForFunction(() => window.inits.length === 1); await f.button().click(); await f.page.evaluate(() => window.unmount()); await finish(f.page);
    assert.deepEqual(await f.page.evaluate(() => window.writes), []); await f.close();
  });
  for (const mode of ["popup-error", "save-error"]) await check(mode + " retains actionable errors and permits retry without success claim", async () => {
    const f = await fixture("primary", mode); await f.page.waitForFunction(() => window.inits.length === 1); await f.button().click();
    if (mode === "popup-error") {
      await f.page.getByText(/Allow pop-ups for this site/).waitFor();
      assert.deepEqual(await f.page.evaluate(() => window.writes), []);
      assert.doesNotMatch(await f.page.locator("#root").textContent(), /fixture launch detail/);
    } else {
      await finish(f.page); await f.page.getByText("Fixture permission denied.").waitFor();
      assert.equal(await f.page.evaluate(() => window.writes.length), 1);
    }
    assert.equal(await f.button().isEnabled(), true); await f.close();
  });
  await check("disabled hook performs no preparation until enabled", async () => {
    const f = await fixture("hook", "hook-disabled"); await f.page.locator("#hook").waitFor();
    assert.deepEqual(await f.page.evaluate(() => [window.requests, window.inits, window.logins]), [[], [], []]);
    await f.page.evaluate(() => window.renderProbe("enabled", true)); await f.page.waitForFunction(() => document.querySelector('#hook').dataset.config === 'fixture-config');
    assert.equal(await f.page.evaluate(() => window.inits.length), 1); assert.deepEqual(await f.page.evaluate(() => window.logins), []); await f.close();
  });
  await check("unmounted pending config cannot initialize SDK afterward", async () => {
    const f = await fixture("hook", "config-deferred"); await f.page.waitForFunction(() => Boolean(window.releaseConfig));
    await f.page.evaluate(() => { window.unmount(); window.releaseConfig(); }); await f.page.waitForTimeout(50);
    assert.deepEqual(await f.page.evaluate(() => [window.inits, window.logins, window.writes]), [[], [], []]); await f.close();
  });
  await check("unchanged Social gate stays Coming soon with its false flag", async () => {
    const f = await fixture("social"); await f.page.getByText("Coming soon — Meta approval pending").waitFor();
    assert.equal(await f.page.getByRole("button", { name: /Coming soon/ }).count(), 2); assert.deepEqual(await f.page.evaluate(() => [window.requests, window.logins, window.writes]), [[], [], []]); await f.close();
  });
  fs.writeFileSync(path.join(out, "controlled-browser-results.json"), JSON.stringify({ status: "passed", cases: results.length, results, source: "Frozen real React hook/settings/secondary and actual Meta SDK wrapper mounted in Chromium; all three release flags explicitly false; controlled API/SDK edges only", applicationBuild: false, providerRequests: false, liveMetaAcceptanceVerified: false }, null, 2) + "\n");
} finally { await browser.close(); await new Promise(resolve => server.close(resolve)); }
