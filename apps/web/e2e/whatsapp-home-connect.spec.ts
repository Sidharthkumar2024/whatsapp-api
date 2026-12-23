import { expect, test, type Page, type Route } from "@playwright/test";
type MetaWindow = Window & { metaLogins: Array<{ callback: (r?: {authResponse?: {code?: string}}) => void; activated: boolean }>; throwMeta?: boolean };
const sdk = `window.metaLogins=[];window.FB={init(){},login(callback){if(window.throwMeta)throw Error('provider-detail');window.metaLogins.push({callback,activated:navigator.userActivation.isActive});}};`;
async function fixture(page: Page, baseURL: string, mode = "") {
  const origin = new URL(baseURL).origin, writes: Array<{path:string;body:unknown}> = [];
  let pending: Route | undefined, loads = 0, saved = false;
  let releaseSave: (() => void) | undefined;
  await page.addInitScript(() => localStorage.setItem("nx_access", "mock-home-access"));
  await page.route("**/*", async r => {
    const q=r.request(), u=new URL(q.url());
    if (u.href === "https://connect.facebook.net/en_US/bundle/sdk.js/") { pending = r; return; }
    if (u.href === "https://connect.facebook.net/en_US/sdk.js") {
      loads++;
      if (mode === "bootstrap") return r.fulfill({ contentType: "text/javascript", body: `window.FB={__buffer:{calls:[]},init(){},login(...args){this.__buffer.calls.push(args);}};const script=document.createElement('script');script.src='https://connect.facebook.net/en_US/bundle/sdk.js/';document.head.appendChild(script);` });
      if (mode==="delayed") {pending=r;return;}
      if (mode==="fail-sdk" && loads===1) return r.abort();
      return r.fulfill({contentType:"text/javascript",body:sdk});
    }
    if (!u.pathname.startsWith("/api/v1/")) return u.origin===origin?r.continue():r.abort();
    const headers={"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Headers":"Authorization, Content-Type","Access-Control-Allow-Methods":"GET, POST, OPTIONS"};
    if(q.method()==="OPTIONS")return r.fulfill({status:204,headers});
    const ok=(data:unknown)=>r.fulfill({headers,json:{success:true,data}});
    if(q.method()!=="GET")writes.push({path:u.pathname,body:q.postDataJSON()});
    switch(u.pathname){
      case "/api/v1/auth/me":return ok({user:{id:"owner",tenantId:"tenant-a",role:mode==="lead"?"TEAM_LEAD":"BUSINESS_ADMIN",name:"Owner",email:"owner@example.test"}});
      case "/api/v1/onboarding/status":return ok({completed:false,completedSteps:0,totalSteps:1,steps:[{key:"connect_whatsapp",title:"Connect WhatsApp Business",done:saved,ctaHref:"/whatsapp-settings",ctaLabel:"Connect now"}]});
      case "/api/v1/analytics/summary":return ok({scope:"tenant",totals:{}});
      case "/api/v1/analytics/home":return ok({period:{from:"2026-12-01",through:"2026-12-10",timeZone:"UTC"},days:[],totals:{sent:0,delivered:0,read:0,received:0},conversations:{open:0,unassigned:0,started:0,closed:0,firstHumanReplySamples:0},recentCampaigns:[]});
      case "/api/v1/whatsapp/numbers":return ok([]);
      case "/api/v1/whatsapp/numbers/capacity":return ok({used:0,limit:1});
      case "/api/v1/whatsapp/config":return ok({wabaId:saved?"123":null,phoneNumberId:saved?"456":null,hasAccessToken:saved,metaBillingDirect:saved});
      case "/api/v1/whatsapp/config/meta-billing/recheck":return ok({status:"unknown"});
      case "/api/v1/whatsapp/embedded-signup/config":return ok(mode==="no-config"?null:{appId:"mock-app",configId:"mock-config"});
      case "/api/v1/whatsapp/embedded-signup":
        if (mode === "hold-save") await new Promise<void>(resolve => { releaseSave = resolve; });
        if(mode==="fail-save")return r.fulfill({status:403,headers,json:{success:false,error:{code:"FORBIDDEN",message:"WhatsApp setup is unavailable for this account."}}});
        saved=true;return ok({webhookSubscribed:false});
      default:return r.fulfill({status:404,headers,json:{success:false,error:{message:"Outside fixture."}}});
    }
  });
  return {writes,loads:()=>loads, releaseSave: () => releaseSave?.(), release:async()=>{await expect.poll(()=>!!pending).toBe(true);await pending!.fulfill({contentType:"text/javascript",body:sdk+(mode === "bootstrap" ? ";window.fbAsyncInit?.();" : "")});}};
}
const card=(p:Page)=>p.getByRole("region",{name:"Connect WhatsApp Business",exact:true});
async function finish(p:Page,event="FINISH",index=-1){await p.evaluate(({event,index})=>{
  const login=(window as MetaWindow).metaLogins.at(index);if(!login)throw Error("No explicit launch");
  window.dispatchEvent(new MessageEvent("message",{origin:"https://www.facebook.com",data:{type:"WA_EMBEDDED_SIGNUP",event,data:{waba_id:"123",phone_number_id:"456"}}}));
  if(event==="FINISH")login.callback({authResponse:{code:"mock-code"}});
},{event,index});}

test("Home opens the existing setup choices without loading Meta or sending a request",async({page,baseURL})=>{
  const f=await fixture(page,baseURL!);await page.goto("/dashboard");
  await expect(card(page).getByRole("link",{name:"Connect now"})).toHaveAttribute("href","/whatsapp-settings#number-setup-options");
  expect(f.loads()).toBe(0);expect(f.writes).toEqual([]);
  await card(page).getByRole("link",{name:"Connect now"}).click();
  await expect(page.getByRole("region",{name:"Choose how to connect",exact:true})).toBeVisible();
  await expect(page.getByText("Keep using the WhatsApp Business app",{exact:true})).toBeVisible();
  expect(await page.evaluate(()=>(window as MetaWindow).metaLogins.length)).toBe(0);expect(f.writes).toEqual([]);
});
const connectButton=(p:Page)=>p.getByRole("button",{name:"Connect with Meta",exact:true});
test("explicit Settings click waits for SDK then saves the selected Meta number only",async({page,baseURL})=>{
  const f=await fixture(page,baseURL!,"delayed");await page.goto("/whatsapp-settings");
  await expect(connectButton(page)).toBeDisabled();expect(f.writes).toEqual([]);
  await f.release();await expect(connectButton(page)).toBeEnabled();
  expect(await page.evaluate(()=>(window as MetaWindow).metaLogins.length)).toBe(0);
  await connectButton(page).click();
  expect(await page.evaluate(()=>(window as MetaWindow).metaLogins.map(x=>x.activated))).toEqual([true]);expect(f.writes).toEqual([]);
  await finish(page);await expect(page.getByRole("status").filter({hasText:"connected"})).toBeVisible();
  // A connected account also starts a read-only billing check, which may or may not have begun yet.
  expect(f.writes.filter(write=>write.path!=="/api/v1/whatsapp/config/meta-billing/recheck")).toEqual([{path:"/api/v1/whatsapp/embedded-signup",body:{code:"mock-code",wabaId:"123",phoneNumberId:"456"}}]);
});
test("no callback offers help; Cancel and provider cancel/error allow retry",async({page,baseURL})=>{
  const f=await fixture(page,baseURL!);await page.clock.install();await page.goto("/whatsapp-settings");
  await connectButton(page).click();await page.clock.runFor(8001);await expect(page.getByText(/If Meta did not open/)).toBeVisible();
  await page.getByRole("button",{name:"Cancel Meta setup"}).click();await expect(connectButton(page)).toBeEnabled();
  await finish(page,"FINISH",0);expect(f.writes).toEqual([]);
  for(const event of ["CANCEL","ERROR"]){await connectButton(page).click();await finish(page,event);await expect(page.getByRole("alert").first()).toBeVisible();await expect(connectButton(page)).toBeEnabled();}
  expect(f.writes).toEqual([]);
});
test("SDK launch failure and backend rejection recover without a connected claim",async({page,baseURL})=>{
  const f=await fixture(page,baseURL!,"fail-save");await page.goto("/whatsapp-settings");await expect(connectButton(page)).toBeEnabled();
  await page.evaluate(()=>{(window as MetaWindow).throwMeta=true;});await connectButton(page).click();await expect(page.getByRole("alert").first()).toContainText("Allow pop-ups");await expect(page.getByRole("alert").first()).not.toContainText("provider-detail");
  await page.evaluate(()=>{(window as MetaWindow).throwMeta=false;});await connectButton(page).click();await finish(page);await expect(page.getByRole("alert").first()).toContainText("unavailable for this account");await expect(connectButton(page)).toBeEnabled();expect(f.writes).toHaveLength(1);
});
test("missing config leaves setup choices and manual navigation visible",async({page,baseURL})=>{
  const f=await fixture(page,baseURL!,"no-config");await page.goto("/dashboard");await expect(card(page).getByRole("link",{name:"Other setup options"})).toHaveAttribute("href","/whatsapp-settings#advanced-whatsapp-heading");expect(f.loads()).toBe(0);
  await card(page).getByRole("link",{name:"Connect now"}).click();await expect(connectButton(page)).toBeDisabled();await expect(page.getByText("Meta sign-in is unavailable. Ask your platform administrator to finish setup.")).toBeVisible();expect(f.writes).toEqual([]);
});
test("SDK network error retries loading without automatically launching",async({page,baseURL})=>{
  await fixture(page,baseURL!,"fail-sdk");await page.goto("/whatsapp-settings");await expect(page.getByText(/could not load/)).toBeVisible();await page.getByRole("button",{name:"Retry loading Meta sign-in"}).click();await expect(connectButton(page)).toBeEnabled();expect(await page.evaluate(()=>(window as MetaWindow).metaLogins.length)).toBe(0);
});
test("Team Leads cannot launch administrator signup",async({page,baseURL})=>{
  const f=await fixture(page,baseURL!,"lead");await page.goto("/dashboard");await expect(page.getByRole("link",{name:"Open inbox",exact:true})).toBeVisible();await expect(card(page)).toHaveCount(0);expect(f.loads()).toBe(0);expect(f.writes).toEqual([]);
});
test("a replaced browser account cannot save an old Meta authorization",async({page,baseURL})=>{
  const f=await fixture(page,baseURL!);await page.goto("/whatsapp-settings");await connectButton(page).click();await page.evaluate(()=>localStorage.setItem("nx_access","replacement-account"));await finish(page);
  await expect(page.getByRole("alert").first()).toContainText("browser account changed");expect(f.writes).toEqual([]);
});
test("saving has no Cancel control and duplicate Meta completion cannot save twice",async({page,baseURL})=>{
  const f=await fixture(page,baseURL!,"hold-save");await page.goto("/whatsapp-settings");await connectButton(page).click();await finish(page);
  await expect(page.getByRole("button",{name:"Connecting…",exact:true})).toBeDisabled();await expect(page.getByRole("button",{name:"Cancel Meta setup"})).toHaveCount(0);
  await finish(page);const saves=()=>f.writes.filter(write=>write.path.endsWith("/embedded-signup"));await expect.poll(()=>saves().length).toBe(1);f.releaseSave();await expect(page.getByRole("status").filter({hasText:"connected"})).toBeVisible();expect(saves()).toHaveLength(1);
});
test("a two-stage Meta bootstrap cannot enable or retain a stale login stub",async({page,baseURL})=>{
  const f=await fixture(page,baseURL!,"bootstrap");await page.goto("/whatsapp-settings");await expect(connectButton(page)).toBeDisabled();expect(await page.evaluate(()=>Object.prototype.hasOwnProperty.call(window.FB,"__buffer"))).toBe(true);expect(f.writes).toEqual([]);
  await f.release();await expect(connectButton(page)).toBeEnabled();await connectButton(page).click();expect(await page.evaluate(()=>(window as MetaWindow).metaLogins.map(x=>x.activated))).toEqual([true]);await finish(page,"CANCEL");await expect(connectButton(page)).toBeEnabled();expect(f.writes).toEqual([]);
});
