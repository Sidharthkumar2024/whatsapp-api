import { randomUUID } from "node:crypto";
import { afterAll,beforeAll,beforeEach,describe,expect,it,vi } from "vitest";
import { prisma, Prisma } from "@nexaflow/db";
import { Permissions, UserRole } from "@nexaflow/shared";
import { encryptToken } from "../lib/tokenCrypto";
const m=vi.hoisted(()=>({credentials:vi.fn(),redis:vi.fn(),audit:vi.fn()}));
vi.mock("./wabaNumber.service",()=>({resolveNumberCredentials:m.credentials}));
vi.mock("../lib/realtime",()=>({emitWhatsAppCallRefresh:vi.fn()}));
vi.mock("../lib/redis",()=>({getRedis:m.redis,getAuthContext:vi.fn(),invalidateAuthContext:vi.fn()}));
vi.mock("./audit.service",()=>({logAudit:m.audit}));
import { assertFreshCallingNumberScope,getCallingPolicy,memberCallingFlags,readCallingPanelPresence,recheckCallingPolicy,saveCallingPolicy,setOwnCallRing,queueUnattendedCall } from "./whatsappCallingPolicy.service";
import { claimWhatsAppCall, preAcceptWhatsAppCall } from "./whatsappCalling.service";
import { defaultCallingPolicy } from "./whatsappCallingPolicy.validation";
const suite=process.env.CALLING_TEST_DATABASE_URL?describe:describe.skip;
const prefix="policy-"+randomUUID(),tenantId=prefix+"-tenant",userId=prefix+"-owner",agentId=prefix+"-agent",numberId=prefix+"-number",phone=prefix+"-phone",waba=prefix+"-waba";
const actor={tenantId,userId,userRole:UserRole.BUSINESS_ADMIN};
let meta:any,postMode="success";const posted:any[]=[];
const config=()=>defaultCallingPolicy("UTC");
const call=()=>prisma.whatsAppCallSession.create({data:{tenantId,wabaNumberId:numberId,phoneNumberId:phone,wabaId:waba,providerCallId:randomUUID(),providerEventAt:new Date(),sdpExpiresAt:new Date(Date.now()+60000),offerEncrypted:encryptToken("v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n")}});
suite("Calling policy real isolated Postgres",()=>{
 beforeAll(async()=>{
  const url=new URL(process.env.CALLING_TEST_DATABASE_URL!);if(!["127.0.0.1","localhost"].includes(url.hostname)||!url.pathname.startsWith("/nexaflow_calling_test_")||process.env.DATABASE_URL!==url.href)throw Error("Calling DB guard failed");
  process.env.WHATSAPP_CALLING_ENABLED="true";process.env.TENANT_TOKEN_ENCRYPTION_KEY="calling-policy-tests-only-long-encryption-key";
  await prisma.tenant.create({data:{id:tenantId,name:"Calling policy test",type:"DIRECT"}});
  await prisma.user.createMany({data:[{id:userId,tenantId,email:prefix+"@example.test",name:"Owner",password:"not-a-live-password",role:"BUSINESS_ADMIN",status:"ACTIVE"},{id:agentId,tenantId,email:prefix+"-agent@example.test",name:"Agent",password:"not-a-live-password",role:"AGENT",status:"ACTIVE"}]});
  await prisma.wabaNumber.create({data:{id:numberId,tenantId,phoneNumberId:phone,wabaId:waba,isPrimary:true}});
 });
 beforeEach(async()=>{
  await prisma.whatsAppCallingPolicy.deleteMany({where:{tenantId}});await prisma.whatsAppCallRingPreference.deleteMany({where:{tenantId}});await prisma.whatsAppCallSession.deleteMany({where:{tenantId}});
  vi.clearAllMocks();posted.length=0;postMode="success";
  meta={calling:{status:"ENABLED",call_icon_visibility:"DEFAULT",call_hours:{status:"DISABLED",timezone_id:"UTC",weekly_operating_hours:[],holiday_schedule:[{date:"2026-12-25",start_time:"1000",end_time:"1200"}]},sip:{status:"DISABLED",servers:[{hostname:"sip.example.test",sip_user_password:"PRIVATE-SIP-SECRET"}]},voicemail:{status:"ENABLED",audio:{default:{announcement_media_id:"media-123"}}}}};
  m.credentials.mockResolvedValue({phoneNumberId:phone,status:"ACTIVE",accessToken:"offline-provider-token"});m.redis.mockRejectedValue(Error("Offline presence"));
  vi.stubGlobal("fetch",vi.fn().mockImplementation(async(_url,options)=>{
   if(options?.method==="POST"){
    const body=JSON.parse(options.body);posted.push(body);
    if(postMode==="timeout")throw Error("Provider timeout");if(postMode==="reject")return Response.json({error:{code:100}},{status:400});
    Object.assign(meta.calling,body.calling);if(postMode==="unrelated")meta.calling.voicemail.status="DISABLED";
    return Response.json({success:true});
   }return Response.json(meta);
  }));
 });
 afterAll(async()=>{vi.unstubAllGlobals();await prisma.tenant.delete({where:{id:tenantId}});await prisma.$disconnect();});
 it("honors workforce availability before any number policy exists, while allowing the default member",async()=>{
  const session=await call(),now=new Date("2026-11-23T12:00:00Z");
  expect(await prisma.whatsAppCallingPolicy.count({where:{tenantId}})).toBe(0);
  expect((await memberCallingFlags(actor,[session],now)).get(session.id)?.answerAvailable).toBe(true);
  try{
   for(const workforce of [{availability:"OFFLINE"},{availability:"BUSY"},{acceptsNewAssignments:false},{timezone:"UTC",weeklyShifts:[{dayOfWeek:1,startMinute:540,endMinute:600,enabled:true}]},{timeOff:[{startsAt:"2026-11-23T00:00:00Z",endsAt:"2026-11-24T00:00:00Z"}]}]){
    await prisma.user.update({where:{id:userId},data:{agentWorkforceConfig:workforce}});
    expect((await memberCallingFlags(actor,[session],now)).get(session.id)?.answerAvailable,JSON.stringify(workforce)).toBe(false);
   }
   await prisma.user.update({where:{id:userId},data:{agentWorkforceConfig:{availability:"OFFLINE"}}});
   await expect(claimWhatsAppCall(actor,session.id)).rejects.toMatchObject({statusCode:403});
   expect(posted).toHaveLength(0);
  }finally{await prisma.user.update({where:{id:userId},data:{agentWorkforceConfig:Prisma.DbNull}});}
 });
 it("writes only owned icon/hours, preserves Meta holidays and unrelated settings, and strips secrets",async()=>{
  const saved=await saveCallingPolicy(actor,numberId,0,{...config(),closedDates:["2026-12-26"],iconVisible:false});
  expect(saved.syncState).toBe("VERIFIED");expect(saved.activeConfig?.closedDates).toEqual(["2026-12-26"]);
  expect(Object.keys(posted[0].calling).sort()).toEqual(["call_icon_visibility"]);
  expect(meta.calling.call_hours.holiday_schedule).toEqual([{date:"2026-12-25",start_time:"1000",end_time:"1200"}]);
  expect(JSON.stringify(saved)).not.toMatch(/PRIVATE-SIP-SECRET|sip.example.test|offline-provider-token|media-123/);
 });
 it("only one concurrent versioned save may reach provider mutation",async()=>{
  const results=await Promise.allSettled([saveCallingPolicy(actor,numberId,0,config()),saveCallingPolicy(actor,numberId,0,config())]);
  expect(results.filter(result=>result.status==="fulfilled")).toHaveLength(1);expect(posted).toHaveLength(1);
 });
 it("keeps an unknown broader policy pending without broadening existing hours, then retries the same config",async()=>{
  const saved=await saveCallingPolicy(actor,numberId,0,{...config(),mode:"CUSTOM",weekly:[{day:1,open:"09:00",close:"17:00"}]});
  postMode="timeout";await expect(saveCallingPolicy(actor,numberId,saved.version,config())).rejects.toThrow("timeout");
  const pending=await getCallingPolicy(actor,numberId);expect(pending.syncState).toBe("UNKNOWN");
  const session=await call();expect((await memberCallingFlags(actor,[session],new Date("2026-11-23T20:00:00Z"))).get(session.id)?.answerAvailable).toBe(false);
  await expect(saveCallingPolicy(actor,numberId,pending.version,config())).rejects.toMatchObject({statusCode:409});
  postMode="success";expect((await recheckCallingPolicy(actor,numberId,true)).syncState).toBe("VERIFIED");
 });
 it("does not claim verified when unrelated Meta settings changed during save",async()=>{
  postMode="unrelated";await expect(saveCallingPolicy(actor,numberId,0,config())).rejects.toMatchObject({statusCode:502});
  expect((await getCallingPolicy(actor,numberId)).syncState).toBe("UNKNOWN");
 });
 it("lets an explicit rejected provider request be corrected without changing the active policy",async()=>{
  postMode="reject";await expect(saveCallingPolicy(actor,numberId,0,config())).rejects.toMatchObject({statusCode:400});
  const view=await getCallingPolicy(actor,numberId);expect(view.syncState).toBe("DIFFERENT");expect(view.activeConfig?.mode).toBe("ANYTIME");
  postMode="success";expect((await saveCallingPolicy(actor,numberId,view.version,config())).syncState).toBe("VERIFIED");
 });
 it("validates tenant-bound teams/members and explicit member routing before a provider write",async()=>{
  await expect(saveCallingPolicy(actor,numberId,0,{...config(),routing:"AGENTS",agentIds:["outside-workspace"]})).rejects.toMatchObject({statusCode:400});expect(posted).toHaveLength(0);
  await saveCallingPolicy(actor,numberId,0,{...config(),routing:"AGENTS",agentIds:[agentId]});
  const session=await call();expect((await memberCallingFlags(actor,[session])).get(session.id)?.answerAvailable).toBe(false);
  expect((await memberCallingFlags({tenantId,userId:agentId,userRole:UserRole.AGENT},[session])).get(session.id)?.answerAvailable).toBe(true);
 });
 it("changes only the actor's panel-ring preference, without granting answer access",async()=>{
  await saveCallingPolicy(actor,numberId,0,{...config(),routing:"AGENTS",agentIds:[agentId]});await setOwnCallRing(actor,numberId,false);
  const session=await call(),flags=(await memberCallingFlags(actor,[session])).get(session.id)!;
  expect(flags).toEqual({answerAvailable:false,ringForMe:false});
  expect(await prisma.whatsAppCallRingPreference.count({where:{tenantId,userId:agentId}})).toBe(0);
 });
 it("does not false-decline when panel presence is unknown, but queues rejection when known offline",async()=>{
  await saveCallingPolicy(actor,numberId,0,{...config(),unattended:"DECLINE"});const session=await call();
  expect((await readCallingPanelPresence(tenantId)).known).toBe(false);
  await queueUnattendedCall(session,[{userId,teamId:null,workforce:null}]);expect((await prisma.whatsAppCallSession.findUniqueOrThrow({where:{id:session.id}})).status).toBe("RINGING");
  m.redis.mockResolvedValue({get:vi.fn().mockResolvedValue(String(Date.now()-180000)),set:vi.fn().mockResolvedValue("OK"),zRemRangeByScore:vi.fn().mockResolvedValue(0),zRange:vi.fn().mockResolvedValue([])});
  await queueUnattendedCall(session,[{userId,teamId:null,workforce:null}],new Date(Date.now()+91000));expect((await prisma.whatsAppCallSession.findUniqueOrThrow({where:{id:session.id}})).endReason).toBe("policy_unavailable");
 });
 it("enforces a newly closed local date after claim and before provider pre-accept",async()=>{
  const session=await call(),claim=await claimWhatsAppCall(actor,session.id);
  await saveCallingPolicy(actor,numberId,0,{...config(),closedDates:[new Date().toISOString().slice(0,10)]});
  await expect(preAcceptWhatsAppCall(actor,session.id,claim.claimToken,"v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n")).rejects.toMatchObject({statusCode:403});
  expect(posted).toHaveLength(1);expect(posted[0].calling).toBeDefined();
 });
 it("treats a healthy empty Redis generation as unknown during recovery warmup",async()=>{
  const now=Date.now(),get=vi.fn().mockResolvedValue(null),set=vi.fn().mockResolvedValue("OK");
  m.redis.mockResolvedValue({get,set,zRemRangeByScore:vi.fn().mockResolvedValue(0),zRange:vi.fn().mockResolvedValue([])});
  expect((await readCallingPanelPresence(tenantId,now)).known).toBe(false);expect(set).toHaveBeenCalled();
  get.mockResolvedValue(String(now));expect((await readCallingPanelPresence(tenantId,now+45000)).known).toBe(false);expect((await readCallingPanelPresence(tenantId,now+91000)).known).toBe(true);
 });

 it("copies existing Meta hours into the first draft and keeps that baseline when a broader first save is uncertain",async()=>{
  meta.calling.call_hours={status:"ENABLED",timezone_id:"UTC",weekly_operating_hours:[{day_of_week:"MONDAY",open_time:"0900",close_time:"1700"}],holiday_schedule:[]};
  const checked=await recheckCallingPolicy(actor,numberId);expect(checked.config.mode).toBe("CUSTOM");expect(checked.config.weekly).toEqual([{day:1,open:"09:00",close:"17:00"}]);
  postMode="timeout";await expect(saveCallingPolicy(actor,numberId,checked.version,config())).rejects.toThrow("timeout");
  const session=await call();expect((await memberCallingFlags(actor,[session],new Date("2026-11-23T20:00:00Z"))).get(session.id)?.answerAvailable).toBe(false);
  expect((await getCallingPolicy(actor,numberId)).activeConfig?.mode).toBe("CUSTOM");
 });

 it("freshly scopes legacy and new number status checks before any Meta request",async()=>{
  await expect(assertFreshCallingNumberScope({...actor,actorUserId:"operator"},numberId)).rejects.toMatchObject({statusCode:403});
  await expect(assertFreshCallingNumberScope(actor,"other-number")).rejects.toMatchObject({statusCode:404});
  await prisma.user.update({where:{id:userId},data:{role:"AGENT"}});
  try{await expect(assertFreshCallingNumberScope(actor,numberId)).rejects.toMatchObject({statusCode:403});expect(posted).toHaveLength(0);}
  finally{await prisma.user.update({where:{id:userId},data:{role:"BUSINESS_ADMIN"}});}
 });
 it("rechecks member custom-role number scope and never promotes an Agent to configuration access",async()=>{
  const member={tenantId,userId:agentId,userRole:UserRole.AGENT};
  const role=await prisma.customRole.create({data:{tenantId,name:"Scoped agent",baseRole:"AGENT",permissions:[Permissions.WHATSAPP_CALL_ANSWER,Permissions.CONVERSATION_READ,Permissions.CONVERSATION_REPLY,Permissions.WABA_CONFIGURE],numberIds:[numberId]}});
  await prisma.user.update({where:{id:agentId},data:{customRoleId:role.id}});
  try{
   await expect(setOwnCallRing(member,numberId,false)).resolves.toEqual({ringEnabled:false});
   await expect(saveCallingPolicy(member,numberId,0,config())).rejects.toMatchObject({statusCode:403});
   await prisma.customRole.update({where:{id:role.id},data:{numberIds:["other-number"]}});
   await expect(setOwnCallRing(member,numberId,true)).rejects.toMatchObject({statusCode:403});
   await prisma.customRole.update({where:{id:role.id},data:{numberIds:[numberId],permissions:[Permissions.CONVERSATION_READ,Permissions.CONVERSATION_REPLY]}});
   await expect(setOwnCallRing(member,numberId,true)).rejects.toMatchObject({statusCode:403});expect(posted).toHaveLength(0);
  }finally{await prisma.user.update({where:{id:agentId},data:{customRoleId:null}});await prisma.customRole.delete({where:{id:role.id}});}
 });
 it("does not promote uncertain pending settings after an unrelated change, even after repeated rechecks",async()=>{
  postMode="unrelated";await expect(saveCallingPolicy(actor,numberId,0,{...config(),iconVisible:false})).rejects.toMatchObject({statusCode:502});
  expect((await recheckCallingPolicy(actor,numberId)).syncState).toBe("UNKNOWN");expect((await recheckCallingPolicy(actor,numberId)).syncState).toBe("UNKNOWN");
  postMode="success";expect((await recheckCallingPolicy(actor,numberId,true)).syncState).toBe("VERIFIED");
 });
 it("verifies real24/7 responses with inactive details omitted and never rewrites hidden hours just for a local timezone",async()=>{
  meta.calling.call_hours={status:"DISABLED"};
  const saved=await saveCallingPolicy(actor,numberId,0,{...config(),timezone:"Asia/Kolkata"});
  expect(saved.syncState).toBe("VERIFIED");expect(saved.config.timezone).toBe("Asia/Kolkata");expect(saved.meta?.hours.timezone).toBe("");expect(posted[0].calling.call_hours).toBeUndefined();
 });
 it("does not verify a provider change that dropped a preserved holiday override",async()=>{
  const original=fetch;
  vi.stubGlobal("fetch",vi.fn().mockImplementation(async(input,options)=>{const result=await original(input,options);if(options?.method==="POST")meta.calling.call_hours.holiday_schedule=[];return result;}));
  await expect(saveCallingPolicy(actor,numberId,0,{...config(),mode:"CUSTOM",weekly:[{day:1,open:"09:00",close:"17:00"}]})).rejects.toMatchObject({statusCode:502});
  expect((await recheckCallingPolicy(actor,numberId)).syncState).toBe("UNKNOWN");
 });

});
