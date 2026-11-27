import {expect,test,type Page} from "@playwright/test";
import type {CallingPolicyView,CallingPolicyConfig} from "@nexaflow/shared";
async function fixture(page:Page,origin:string,{unknown=false,theme="dark"}:{unknown?:boolean;theme?:string}={}){
 let ring=true,incoming=false;const writes:Array<{path:string;body:any}>=[];
 const config:CallingPolicyConfig={mode:"ANYTIME",timezone:"UTC",weekly:[{day:1,open:"09:00",close:"17:00"}],closedDates:[],iconVisible:true,routing:"EVERYONE",teamId:null,agentIds:[],unattended:"RING"};
 let view:CallingPolicyView={version:0,config,activeConfig:null,syncState:"DRAFT",meta:null,metaCheckedAt:null,ringMyPanel:true,teams:[{id:"sales-team",name:"Sales team"}],members:[{id:"owner",name:"Workspace Owner",role:"BUSINESS_ADMIN",teamId:null},{id:"sales-agent",name:"Demo Sales",role:"AGENT",teamId:"sales-team"}],businessHours:{enabled:true,timezone:"Asia/Kolkata",supported:true,reason:null,weekly:[{day:1,open:"10:00",close:"18:00"}],closedDates:[]}};
 await page.addInitScript(theme=>{
  localStorage.setItem("nx_access",`head.${btoa(JSON.stringify({userId:"owner",tenantId:"business",role:"BUSINESS_ADMIN",exp:Math.floor(Date.now()/1000)+3600}))}.fixture`);localStorage.setItem("nx-theme",theme);
  const Original=window.AudioContext;Object.assign(window,{ringtoneContexts:0,ringtoneOscillators:0});
  window.AudioContext=class extends Original{constructor(options?:AudioContextOptions){super(options);(window as any).ringtoneContexts++;}createOscillator(){(window as any).ringtoneOscillators++;return super.createOscillator();}};
 },theme);
 await page.route("**/*",async route=>{
  const request=route.request(),url=new URL(request.url());if(!url.pathname.startsWith("/api/v1/"))return url.origin===origin?route.continue():route.abort();
  const headers={"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Headers":"Authorization, Content-Type","Access-Control-Allow-Methods":"GET, POST, PUT, OPTIONS"};if(request.method()==="OPTIONS")return route.fulfill({status:204,headers});
  const send=(data:unknown)=>route.fulfill({headers,json:{success:true,data}});
  if(url.pathname==="/api/v1/auth/me")return send({user:{id:"owner",tenantId:"business",role:"BUSINESS_ADMIN",name:"Workspace Owner",email:"owner@example.test"}});
  if(url.pathname==="/api/v1/whatsapp/numbers/n1/overview")return send({number:{id:"n1",tenantId:"business",wabaId:"123",phoneNumberId:"456",label:"Sales",displayPhoneNumber:"+919876543210",status:"ACTIVE",isPrimary:true},health:{status:"unavailable"},events:[],last30Days:{sent:0,failed:0,openChats:0}});
  if(url.pathname.endsWith("/read-receipts"))return send({readReceiptsOnOpen:false,readReceiptsOnArrival:false,typingIndicatorEnabled:false});
  if(url.pathname==="/api/v1/whatsapp-calls/discovery")return send({enabled:true,iceServers:[]});
  if(url.pathname==="/api/v1/whatsapp-calls")return send({numbers:[{id:"n1",label:"Sales",ringEnabled:ring}],calls:incoming?[{id:"incoming",numberId:"n1",caller:"Local caller",status:"RINGING",answerAvailable:true,ringForMe:ring,claimedByMe:false,createdAt:new Date().toISOString(),expiresAt:new Date(Date.now()+60000).toISOString(),connectedAt:null,durationSeconds:null}]:[]});
  if(url.pathname.endsWith("/panel-presence"))return send({known:true});
  if(url.pathname==="/api/v1/whatsapp-calls/numbers/n1/policy"){
   if(request.method()==="PUT"){const body=request.postDataJSON();writes.push({path:url.pathname,body});view={...view,version:view.version+1,config:body.config,syncState:unknown?"UNKNOWN":"VERIFIED",activeConfig:unknown?view.activeConfig:body.config,metaCheckedAt:new Date().toISOString(),meta:{status:"ENABLED",iconVisible:body.config.iconVisible,sipEnabled:false,hours:{enabled:body.config.mode!=="ANYTIME",timezone:body.config.timezone,weekly:body.config.weekly,holidays:[]}}};if(unknown)return route.fulfill({status:502,headers,json:{success:false,error:{code:"BAD_REQUEST",message:"Meta confirmation pending. Recheck before retrying."}}});}
   return send(view);
  }
  if(url.pathname.endsWith("/policy/recheck")){writes.push({path:url.pathname,body:request.postDataJSON()});view={...view,syncState:"VERIFIED",activeConfig:view.config,metaCheckedAt:new Date().toISOString(),meta:{status:"ENABLED",iconVisible:view.config.iconVisible,sipEnabled:false,hours:{enabled:view.config.mode!=="ANYTIME",timezone:view.config.timezone,weekly:view.config.weekly,holidays:[]}}};return send(view);}
  if(url.pathname.endsWith("/ring-preference")){const body=request.postDataJSON();writes.push({path:url.pathname,body});ring=body.enabled;return send({ringEnabled:ring});}
  if(url.pathname.endsWith("/status"))return send({enabled:true});
  if(url.pathname.endsWith("/unread-count"))return send({count:0});
  return route.fulfill({status:404,headers,json:{success:false,error:{code:"NOT_FOUND",message:"Fixture does not expose this path."}}});
 });
 await page.goto("/whatsapp-numbers/n1?tab=calling");await expect(page.getByRole("heading",{name:"WhatsApp Calling · Beta",exact:true})).toBeVisible();
 await page.getByRole("button",{name:"Open WhatsApp calls",exact:true}).click();await expect(page.getByRole("button",{name:"Calling settings",exact:true})).toBeVisible();
 return{writes,setIncoming:(value:boolean)=>{incoming=value;}};
}
test("calling settings save timezone, two shifts, closed date and chosen agent with48pxcontrols",async({page,baseURL})=>{
 const f=await fixture(page,new URL(baseURL!).origin,{});await page.getByRole("button",{name:"Calling settings",exact:true}).click();const dialog=page.getByRole("dialog",{name:"Calling settings",exact:true});
 await dialog.getByLabel("Calling hours",{exact:true}).selectOption("CUSTOM");await dialog.getByRole("combobox",{name:"Time zone",exact:true}).fill("Asia/Kolkata");
 const monday=dialog.locator('[data-calling-day="1"]');await monday.getByRole("button",{name:"Add second range"}).click();await expect(monday.locator('input[type="time"]')).toHaveCount(4);await expect(monday.getByRole("button",{name:"Add second range"})).toHaveCount(0);
 await dialog.getByLabel("Add a closed date",{exact:true}).fill("2026-12-25");await dialog.getByRole("button",{name:"Add date",exact:true}).click();await expect(dialog.getByRole("button",{name:"Remove closed date 2026-12-25"})).toBeVisible();
 await dialog.getByLabel("Who can answer",{exact:true}).selectOption("AGENTS");await dialog.getByLabel("Find a member",{exact:true}).fill("Demo");await dialog.getByRole("checkbox",{name:/Demo Sales/}).check();await dialog.getByLabel("When nobody is available",{exact:true}).selectOption("DECLINE");
 const save=dialog.getByRole("button",{name:"Save calling settings",exact:true});expect((await save.boundingBox())!.height).toBeGreaterThanOrEqual(48);await save.click();await expect(dialog.getByRole("status")).toHaveText("Saved and rechecked at Meta.");
 expect(f.writes[0].body.version).toBe(0);expect(f.writes[0].body.config).toMatchObject({mode:"CUSTOM",timezone:"Asia/Kolkata",closedDates:["2026-12-25"],routing:"AGENTS",agentIds:["sales-agent"],unattended:"DECLINE"});expect(f.writes[0].body.config.weekly).toHaveLength(2);
 await dialog.evaluate(element=>{element.scrollTop=0;});
 await dialog.screenshot({path:test.info().outputPath("nexa-calling-settings-dark.png"),animations:"disabled"});
});
test("an unconfirmed save retains the draft and disablesnewsaveuntilrecheck",async({page,baseURL})=>{
 await fixture(page,new URL(baseURL!).origin,{unknown:true});await page.getByRole("button",{name:"Calling settings",exact:true}).click();const dialog=page.getByRole("dialog",{name:"Calling settings",exact:true});
 await dialog.getByRole("checkbox",{name:"Show the call button on WhatsApp",exact:true}).uncheck();await dialog.getByRole("button",{name:"Save calling settings",exact:true}).click();await expect(dialog.getByRole("alert")).toContainText("Meta confirmation pending");await expect(dialog.getByText("Confirmation pending",{exact:true})).toBeVisible();await expect(dialog.getByRole("button",{name:"Save calling settings",exact:true})).toBeDisabled();
 await dialog.getByRole("button",{name:"Recheck at Meta",exact:true}).click();await expect(dialog.getByRole("status")).toContainText("Meta status checked");await expect(dialog.getByText("Confirmation pending",{exact:true})).toHaveCount(0);
});
test("mobile settings and ownpanelringpreference work without an implicit ringtone",async({page,baseURL})=>{
 await page.setViewportSize({width:390,height:844});const f=await fixture(page,new URL(baseURL!).origin,{theme:"light"});
 expect(await page.evaluate(()=>(window as any).ringtoneContexts)).toBe(0);
 await page.getByRole("checkbox",{name:"Ring my panel for Sales",exact:true}).uncheck();await expect.poll(()=>f.writes.some(write=>write.path.endsWith("ring-preference"))).toBe(true);expect(f.writes.find(write=>write.path.endsWith("ring-preference"))!.body).toEqual({enabled:false});
 await page.getByRole("button",{name:"Calling settings",exact:true}).click();const dialog=page.getByRole("dialog",{name:"Calling settings",exact:true});await dialog.getByLabel("Calling hours",{exact:true}).selectOption("BUSINESS_HOURS");await expect(dialog.getByRole("combobox",{name:"Time zone",exact:true})).toHaveValue("Asia/Kolkata");await expect(dialog.getByRole("combobox",{name:"Time zone",exact:true})).toBeDisabled();
 expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);await dialog.screenshot({path:test.info().outputPath("nexa-calling-settings-mobile.png"),animations:"disabled"});await dialog.getByRole("button",{name:"Close calling settings",exact:true}).click();
 await page.getByRole("button",{name:"Enable ringtone in this tab",exact:true}).click();await expect(page.getByRole("button",{name:"Ringtone on — mute",exact:true})).toBeVisible();expect(await page.evaluate(()=>(window as any).ringtoneContexts)).toBe(1);
 f.setIncoming(true);await page.getByRole("checkbox",{name:"Ring my panel for Sales",exact:true}).check();await expect.poll(()=>page.evaluate(()=>(window as any).ringtoneOscillators),{timeout:6000}).toBeGreaterThan(0);
});
