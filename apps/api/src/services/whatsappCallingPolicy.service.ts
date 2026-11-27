import { createHash, randomUUID } from "node:crypto";
import { prisma, Prisma, type WhatsAppCallSession } from "@nexaflow/db";
import { ApiError, ErrorCodes, CALLING_DAYS, type CallingPolicyConfig, type CallingPolicyView, type CallingMetaSnapshot, UserRole, RolePermissions, Permissions } from "@nexaflow/shared";
import type { CallActor } from "./whatsappCalling.service";
import { resolveNumberCredentials } from "./wabaNumber.service";
import { META_GRAPH_BASE } from "../lib/metaGraph";
import { logAudit } from "./audit.service";
import { getBusinessHours } from "./businessHours.service";
import { normalizeAgentWorkforceConfig, isWithinAgentShift, isAgentOnTimeOff } from "./agentWorkforce.service";
import { getRedis } from "../lib/redis";
import { callingPolicySchema, metaHours, metaMatches, policyConfig, policyOpen, policyFromMeta } from "./whatsappCallingPolicy.validation";

const fail=(status:number,message:string)=>new ApiError(status===409?ErrorCodes.CONFLICT:status===404?ErrorCodes.NOT_FOUND:status===403?ErrorCodes.FORBIDDEN:ErrorCodes.BAD_REQUEST,status,message);
type MetaRead={snapshot:CallingMetaSnapshot;fingerprint:string};
const json=(value:unknown)=>value as Prisma.InputJsonValue;
async function fresh(actor:CallActor){return(await import("./whatsappCalling.service")).currentCallActor(actor);}
async function administrator(actor:CallActor){const current=await fresh(actor);if(current.userRole!==UserRole.BUSINESS_ADMIN || current.customRole && !current.customRole.permissions.includes(Permissions.WABA_CONFIGURE))throw fail(403,"Business Admin calling configuration permission required.");return current;}
/** Also used by the legacy number toggle/check while the browser feature is staged off. */
export async function assertFreshCallingNumberScope(actor:CallActor,id:string){
 actor=await administrator(actor);
 const ids=actor.customRole?.numberIds??[];
 const number=await prisma.wabaNumber.findFirst({where:{id,tenantId:actor.tenantId!,...(ids.length?{id:{equals:id,in:ids}}:{})},select:{id:true}});
 if(!number)throw fail(404,"This WhatsApp number is outside your current scope.");
 return actor;
}
async function ownNumber(actor:CallActor,id:string){
 const number=await prisma.wabaNumber.findFirst({where:{id,tenantId:actor.tenantId!,status:"ACTIVE"}});
 if(!number || !number.wabaId)throw fail(404,"This WhatsApp number is not available.");
 if(actor.customRole?.numberIds?.length && !(actor.customRole.numberIds ?? []).includes(id))throw fail(403,"This number is outside your role.");
 return number;
}
async function metaToken(tenantId:string,id:string,phoneNumberId:string){const credentials=await resolveNumberCredentials(tenantId,id);if(!credentials?.accessToken || credentials.phoneNumberId!==phoneNumberId || credentials.status!=="ACTIVE")throw fail(400,"Connect this number before checking or saving Meta settings.");return credentials.accessToken;}
const clock=(value:unknown)=>{const text=String(value).padStart(4,"0");if(!/^(?:[01]\d|2[0-3])[0-5]\d$/.test(text))throw fail(502,"Meta returned an unsupported calling schedule.");return`${text.slice(0,2)}:${text.slice(2)}`;};
export function parseCallingMeta(input:unknown):MetaRead{
 const raw=(input as {calling?:any;data?:Array<{calling?:any}>})?.calling ?? (input as any)?.data?.[0]?.calling;
 if(!raw || !["ENABLED","DISABLED"].includes(raw.status))throw fail(502,"Meta calling status is unavailable.");
 const hours=raw.call_hours;
 if(hours && !["ENABLED","DISABLED"].includes(hours.status))throw fail(502,"Meta calling hours are unavailable.");
 const weekly=Array.isArray(hours?.weekly_operating_hours)?hours.weekly_operating_hours.map((entry:any)=>{const day=CALLING_DAYS.indexOf(entry.day_of_week);if(day<0)throw fail(502,"Meta returned an unsupported calling day.");return{day,open:clock(entry.open_time),close:clock(entry.close_time)};}):[];
 const holidays=Array.isArray(hours?.holiday_schedule)?hours.holiday_schedule.map((entry:any)=>{if(typeof entry.date!=="string" || !/^\d{4}-\d{2}-\d{2}$/.test(entry.date))throw fail(502,"Meta returned an unsupported holiday override.");return{date:entry.date,start_time:clock(entry.start_time).replace(":",""),end_time:clock(entry.end_time).replace(":","")};}):[];
 if(raw.call_icon_visibility && !["DEFAULT","DISABLE_ALL"].includes(raw.call_icon_visibility))throw fail(502,"Meta returned an unsupported call icon setting.");
 if(raw.sip?.status && !["ENABLED","DISABLED"].includes(raw.sip.status))throw fail(502,"Meta calling transport is unavailable.");
 if(hours?.status==="ENABLED" && !weekly.length)throw fail(502,"Meta returned empty calling hours.");
 const snapshot:CallingMetaSnapshot={status:raw.status,iconVisible:raw.call_icon_visibility!=="DISABLE_ALL",hours:{enabled:hours?.status==="ENABLED",timezone:typeof hours?.timezone_id==="string"?hours.timezone_id:"",weekly,holidays},sipEnabled:raw.sip?.status==="ENABLED"};
 // Only a fingerprint is retained for unrelated settings. Never copy SIP credentials to a DTO/DB.
 const unrelated={sip:{status:raw.sip?.status,servers:Array.isArray(raw.sip?.servers)?raw.sip.servers.map((server:any)=>({hostname:server.hostname,port:server.port})):[]},audio:raw.audio,voicemail:raw.voicemail,callback_permission_status:raw.callback_permission_status,call_permission_mode:raw.call_permission_mode,call_icons:raw.call_icons};
 if(!callingPolicySchema.safeParse(policyFromMeta(snapshot)).success)throw fail(502,"Meta returned unsupported calling hours.");
 return{snapshot,fingerprint:createHash("sha256").update(JSON.stringify(unrelated)).digest("hex")};
}
function baselineFingerprint(meta:MetaRead){
 const holidays=[...meta.snapshot.hours.holidays].sort((a,b)=>a.date.localeCompare(b.date)||a.start_time.localeCompare(b.start_time)||a.end_time.localeCompare(b.end_time));
 return createHash("sha256").update(JSON.stringify({status:meta.snapshot.status,unrelated:meta.fingerprint,holidays})).digest("hex");
}
async function readMeta(number:{tenantId:string;id:string;phoneNumberId:string}):Promise<MetaRead>{
 const token=await metaToken(number.tenantId,number.id,number.phoneNumberId);
 const response=await fetch(`${META_GRAPH_BASE}/${encodeURIComponent(number.phoneNumberId)}/settings`,{headers:{Authorization:`Bearer ${token}`},redirect:"error",signal:AbortSignal.timeout(10000)});
 if(!response.ok)throw fail(502,"Meta calling settings could not be checked.");
 return parseCallingMeta(await response.json().catch(()=>{throw fail(502,"Meta returned invalid calling settings.");}));
}
function publicSnapshot(value:unknown):CallingMetaSnapshot|null{const raw=value as {snapshot?:CallingMetaSnapshot}|null;return raw?.snapshot ?? null;}
function eligibleRole(user:{role:string;customRole:{permissions:string[];tenantId:string}|null},tenantId:string){
 const required=[Permissions.WHATSAPP_CALL_ANSWER,Permissions.CONVERSATION_READ,Permissions.CONVERSATION_REPLY];
 return ["BUSINESS_ADMIN","TEAM_LEAD","AGENT"].includes(user.role) && required.every(permission=>RolePermissions[user.role as UserRole]?.includes(permission) && (!user.customRole || user.customRole.tenantId===tenantId && user.customRole.permissions.includes(permission)));
}
async function businessSnapshot(tenantId:string){
 const business=await getBusinessHours(tenantId);let reason:string|null=null;
 const weekly=business.schedule.flatMap((day,index)=>day.open?[{day:index,open:day.start,close:day.end},...(day.split?[{day:index,open:day.split.start,close:day.split.end}]:[])]:[]);
 if(!business.enabled)reason="Set and enable workspace Business hours first.";
 else if(weekly.some(range=>range.open>=range.close))reason="Overnight business hours cannot be copied to Meta. Use same-day custom ranges.";
 else if(!weekly.length)reason="Workspace Business hours have no open ranges.";
 const closedDates=(business.holidays??[]).map(holiday=>holiday.date);
 if(closedDates.length>20)reason="Calling supports at most 20 closed dates. Choose a custom schedule with up to 20 dates.";
 return{enabled:business.enabled,timezone:business.timezone,supported:!reason,reason,weekly,closedDates};
}
export async function getCallingPolicy(actor:CallActor,id:string):Promise<CallingPolicyView>{
 actor=await administrator(actor);const number=await ownNumber(actor,id);
 const [stored,ring,teams,users,business]=await Promise.all([
  prisma.whatsAppCallingPolicy.findUnique({where:{wabaNumberId:id}}),prisma.whatsAppCallRingPreference.findUnique({where:{wabaNumberId_userId:{wabaNumberId:id,userId:actor.userId!}}}),
  prisma.team.findMany({where:{tenantId:actor.tenantId!},select:{id:true,name:true}}),prisma.user.findMany({where:{tenantId:actor.tenantId!,status:"ACTIVE",role:{in:["BUSINESS_ADMIN","TEAM_LEAD","AGENT"]}},select:{id:true,name:true,role:true,assignedTeamId:true,customRole:{select:{tenantId:true,permissions:true,numberIds:true}}}}),businessSnapshot(actor.tenantId!),
 ]);
 const bound=stored && stored.tenantId===actor.tenantId && stored.phoneNumberId===number.phoneNumberId && stored.wabaId===number.wabaId ? stored:null;
 const active=policyConfig(bound?.activeConfig),pending=policyConfig(bound?.pendingConfig);
 return{version:stored?.version??0,config:pending??active??policyFromMeta(publicSnapshot(bound?.metaSnapshot),business.timezone),activeConfig:active,syncState:(bound?.syncState??"DRAFT") as CallingPolicyView["syncState"],meta:publicSnapshot(bound?.metaSnapshot),metaCheckedAt:bound?.metaCheckedAt?.toISOString()??null,ringMyPanel:ring?.ringEnabled??true,teams,members:users.filter(user=>eligibleRole(user,actor.tenantId!) && (!user.customRole?.numberIds.length || user.customRole.numberIds.includes(id))).map(user=>({id:user.id,name:user.name,role:user.role,teamId:user.assignedTeamId})),businessHours:business};
}
async function desiredConfig(actor:CallActor,numberId:string,input:unknown){
 let config=callingPolicySchema.parse(input);
 if(config.mode==="BUSINESS_HOURS"){
  const business=await businessSnapshot(actor.tenantId!);if(!business.supported)throw fail(400,business.reason!);
  config=callingPolicySchema.parse({...config,timezone:business.timezone,weekly:business.weekly,closedDates:[...new Set([...config.closedDates,...business.closedDates])]});
 }
 if(config.routing==="TEAM" && !await prisma.team.findFirst({where:{id:config.teamId!,tenantId:actor.tenantId!},select:{id:true}}))throw fail(400,"Choose a team in this workspace.");
 if(config.routing==="AGENTS"){
  const users=await prisma.user.findMany({where:{tenantId:actor.tenantId!,id:{in:config.agentIds},status:"ACTIVE"},select:{id:true,role:true,customRole:{select:{tenantId:true,permissions:true,numberIds:true}}}});
  if(users.length!==config.agentIds.length || users.some(user=>!eligibleRole(user,actor.tenantId!) || user.customRole?.numberIds.length && !user.customRole.numberIds.includes(numberId)))throw fail(400,"Selected members must be active and permitted to answer this number.");
 }
 return config;
}
async function applyReserved(actor:CallActor,number:Awaited<ReturnType<typeof ownNumber>>,rowId:string,operationId:string,config:CallingPolicyConfig,before:MetaRead){
 try{
  const current=await ownNumber(await administrator(actor),number.id);
  if(current.phoneNumberId!==number.phoneNumberId || current.wabaId!==number.wabaId)throw fail(409,"The WhatsApp connection changed. Recheck the number first.");
  const token=await metaToken(number.tenantId,number.id,number.phoneNumberId);
  // Status, SIP, codecs, voicemail and callback settings are deliberately omitted/preserved.
  const response=await fetch(`${META_GRAPH_BASE}/${encodeURIComponent(number.phoneNumberId)}/settings`,{method:"POST",headers:{Authorization:`Bearer ${token}`,"Content-Type":"application/json"},body:JSON.stringify({calling:{call_icon_visibility:config.iconVisible?"DEFAULT":"DISABLE_ALL",...(config.mode==="ANYTIME"&&!before.snapshot.hours.enabled?{}:{call_hours:metaHours(config,before.snapshot)})}}),redirect:"error",signal:AbortSignal.timeout(10000)});
  if(!response.ok){if(response.status>=400 && response.status<500 && response.status!==429){await prisma.whatsAppCallingPolicy.updateMany({where:{id:rowId,operationId},data:{pendingConfig:Prisma.DbNull,pendingMetaBaseline:Prisma.DbNull,syncState:"DIFFERENT",operationId:null}});throw fail(400,"Meta rejected these settings. Review the schedule and try again.");}throw fail(502,"Meta did not confirm these settings.");}
  const result=await response.json().catch(()=>null);if(result?.success!==true)throw fail(502,"Meta did not confirm these settings.");
  const after=await readMeta(number);
  if(!metaMatches(config,after.snapshot) || baselineFingerprint(before)!==baselineFingerprint(after))throw fail(502,"Meta settings have not matched the requested change yet. Recheck before retrying.");
  const authorized=await ownNumber(await administrator(actor),number.id);
  if(authorized.phoneNumberId!==number.phoneNumberId || authorized.wabaId!==number.wabaId)throw fail(409,"The WhatsApp connection changed before confirmation.");
  const saved=await prisma.whatsAppCallingPolicy.updateMany({where:{id:rowId,operationId,syncState:"APPLYING"},data:{activeConfig:json(config),pendingConfig:Prisma.DbNull,pendingMetaBaseline:Prisma.DbNull,syncState:"VERIFIED",operationId:null,metaSnapshot:json(after),metaCheckedAt:new Date()}});
  if(!saved.count)throw fail(409,"The settings operation changed. Reload before saving.");
  await logAudit({tenantId:actor.tenantId!,userId:actor.userId!,action:"UPDATE",resource:"WhatsAppCallingPolicy",resourceId:rowId,newValues:{syncState:"VERIFIED"}});
 }catch(error){const changed=await prisma.whatsAppCallingPolicy.updateMany({where:{id:rowId,operationId,syncState:"APPLYING"},data:{syncState:"UNKNOWN"}});if(changed.count)await logAudit({tenantId:actor.tenantId!,userId:actor.userId!,action:"UPDATE",resource:"WhatsAppCallingPolicy",resourceId:rowId,newValues:{syncState:"UNKNOWN"}});throw error;}
 return getCallingPolicy(actor,number.id);
}
export async function saveCallingPolicy(actor:CallActor,id:string,version:number,input:unknown){
 actor=await administrator(actor);const number=await ownNumber(actor,id),config=await desiredConfig(actor,id,input);
 const before=await readMeta(number),operationId=randomUUID(),now=new Date();
 const existing=await prisma.whatsAppCallingPolicy.findUnique({where:{wabaNumberId:id}});
 let rowId:string;
 if(existing){
  if(existing.version!==version || existing.pendingConfig || existing.syncState==="APPLYING")throw fail(409,"A settings change is pending or the version changed. Recheck it first.");
  const bound=existing.phoneNumberId===number.phoneNumberId && existing.wabaId===number.wabaId;
  const updated=await prisma.whatsAppCallingPolicy.updateMany({where:{id:existing.id,tenantId:actor.tenantId!,version,pendingConfig:{equals:Prisma.DbNull},syncState:{not:"APPLYING"}},data:{phoneNumberId:number.phoneNumberId,wabaId:number.wabaId!,version:{increment:1},pendingConfig:json(config),pendingMetaBaseline:json(before),activeConfig:bound&&existing.activeConfig?existing.activeConfig:json(policyFromMeta(before.snapshot,config.timezone)),syncState:"APPLYING",operationId,operationStartedAt:now,metaSnapshot:json(before),metaCheckedAt:now,updatedById:actor.userId!}});
  if(!updated.count)throw fail(409,"Another administrator saved first. Reload the settings.");rowId=existing.id;
 }else{
  if(version!==0)throw fail(409,"Reload the number settings.");
  rowId=randomUUID();
  const created=await prisma.whatsAppCallingPolicy.createMany({data:[{id:rowId,tenantId:actor.tenantId!,wabaNumberId:id,phoneNumberId:number.phoneNumberId,wabaId:number.wabaId!,version:1,activeConfig:json(policyFromMeta(before.snapshot,config.timezone)),pendingConfig:json(config),pendingMetaBaseline:json(before),syncState:"APPLYING",operationId,operationStartedAt:now,metaSnapshot:json(before),metaCheckedAt:now,updatedById:actor.userId!}],skipDuplicates:true});
  if(!created.count)throw fail(409,"Another administrator saved first. Reload the settings.");
 }
 await logAudit({tenantId:actor.tenantId!,userId:actor.userId!,action:"UPDATE",resource:"WhatsAppCallingPolicy",resourceId:rowId,newValues:{syncState:"APPLYING",version:version+1}});
 return applyReserved(actor,number,rowId,operationId,config,before);
}
export async function recheckCallingPolicy(actor:CallActor,id:string,retry=false){
 actor=await administrator(actor);const number=await ownNumber(actor,id),row=await prisma.whatsAppCallingPolicy.findUnique({where:{wabaNumberId:id}});
 if(row?.syncState==="APPLYING" && row.operationStartedAt && row.operationStartedAt.getTime()>Date.now()-30000)throw fail(409,"The current save is still in progress. Recheck shortly.");
 const before=await readMeta(number);
 const current=await ownNumber(await administrator(actor),id);if(current.phoneNumberId!==number.phoneNumberId||current.wabaId!==number.wabaId)throw fail(409,"The WhatsApp connection changed. Recheck the number first.");
 const bound=row && row.tenantId===actor.tenantId && row.phoneNumberId===number.phoneNumberId && row.wabaId===number.wabaId;
 const pending=bound?policyConfig(row.pendingConfig):null,active=bound?policyConfig(row.activeConfig):null;
 if(!row){await prisma.whatsAppCallingPolicy.createMany({data:[{tenantId:actor.tenantId!,wabaNumberId:id,phoneNumberId:number.phoneNumberId,wabaId:number.wabaId!,metaSnapshot:json(before),metaCheckedAt:new Date()}],skipDuplicates:true});return getCallingPolicy(actor,id);}
 if(pending && retry){
  const operationId=randomUUID();const reserved=await prisma.whatsAppCallingPolicy.updateMany({where:{id:row.id,version:row.version,syncState:{not:"APPLYING"}},data:{version:{increment:1},operationId,operationStartedAt:new Date(),syncState:"APPLYING",pendingMetaBaseline:json(before),metaSnapshot:json(before),metaCheckedAt:new Date()}});
  if(!reserved.count)throw fail(409,"The pending settings changed. Reload first.");return applyReserved(actor,number,row.id,operationId,pending,before);
 }
 const baseline=row.pendingMetaBaseline as unknown as MetaRead|null;
 const preserved=Boolean(baseline && baseline.snapshot && baseline.fingerprint && baselineFingerprint(baseline)===baselineFingerprint(before));
 const matches=pending?metaMatches(pending,before.snapshot)&&preserved:active?metaMatches(active,before.snapshot):false;
 await prisma.whatsAppCallingPolicy.updateMany({where:{id:row.id,tenantId:actor.tenantId!,version:row.version},data:{metaSnapshot:json(before),metaCheckedAt:new Date(),syncState:pending?(matches?"VERIFIED":"UNKNOWN"):active?(matches?"VERIFIED":"DIFFERENT"):"DRAFT",...(pending && matches?{activeConfig:json(pending),pendingConfig:Prisma.DbNull,pendingMetaBaseline:Prisma.DbNull,operationId:null}:{}),...(row.syncState==="APPLYING"?{operationId:null}:{} )}});
 return getCallingPolicy(actor,id);
}
export async function setOwnCallRing(actor:CallActor,id:string,enabled:boolean){actor=await fresh(actor);await ownNumber(actor,id);await prisma.whatsAppCallRingPreference.upsert({where:{wabaNumberId_userId:{wabaNumberId:id,userId:actor.userId!}},create:{tenantId:actor.tenantId!,wabaNumberId:id,userId:actor.userId!,ringEnabled:enabled},update:{ringEnabled:enabled}});return{ringEnabled:enabled};}

export function policyRoutesTo(config:CallingPolicyConfig,user:{userId?:string;teamId?:string|null}){return config.routing==="EVERYONE" || config.routing==="TEAM" && Boolean(config.teamId && config.teamId===user.teamId) || config.routing==="AGENTS" && config.agentIds.includes(user.userId??"");}
export async function memberCallingFlags(actor:CallActor,calls:WhatsAppCallSession[],now=new Date()){
 const ids=[...new Set(calls.flatMap(call=>call.wabaNumberId?[call.wabaNumberId]:[]))];
 const [policies,preferences,user]=await Promise.all([prisma.whatsAppCallingPolicy.findMany({where:{tenantId:actor.tenantId!,wabaNumberId:{in:ids}}}),prisma.whatsAppCallRingPreference.findMany({where:{tenantId:actor.tenantId!,userId:actor.userId!,wabaNumberId:{in:ids}}}),prisma.user.findFirst({where:{id:actor.userId!,tenantId:actor.tenantId!},select:{assignedTeamId:true,agentWorkforceConfig:true}})]);
 const result=new Map<string,{answerAvailable:boolean;ringForMe:boolean}>();
 for(const call of calls){
  const row=policies.find(policy=>policy.wabaNumberId===call.wabaNumberId && policy.phoneNumberId===call.phoneNumberId && policy.wabaId===call.wabaId);
  const configs=row?[policyConfig(row.activeConfig)??policyFromMeta(publicSnapshot(row.metaSnapshot)),policyConfig(row.pendingConfig)].filter((config):config is CallingPolicyConfig=>Boolean(config)):[];
  const workforce=normalizeAgentWorkforceConfig(user?.agentWorkforceConfig);
  const invalid=Boolean(row && (row.activeConfig && !policyConfig(row.activeConfig) || row.pendingConfig && !policyConfig(row.pendingConfig)));
  const snapshot=publicSnapshot(row?.metaSnapshot);
  const providerReady=!snapshot || snapshot.status==="ENABLED" && !snapshot.sipEnabled;
  const permitted=!invalid && providerReady && Boolean(user) && configs.every(config=>policyOpen(config,now) && policyRoutesTo(config,{userId:actor.userId,teamId:user?.assignedTeamId}));
  const available=workforce.availability==="AVAILABLE" && workforce.acceptsNewAssignments && isWithinAgentShift(workforce,now) && !isAgentOnTimeOff(workforce,now);
  result.set(call.id,{answerAvailable:permitted && available,ringForMe:preferences.find(pref=>pref.wabaNumberId===call.wabaNumberId)?.ringEnabled!==false});
 }
 return result;
}
const presenceKey=(tenantId:string)=>`call-panel:{${tenantId}}`;
const bounded=<T>(promise:Promise<T>)=>Promise.race([promise,new Promise<never>((_resolve,reject)=>{const timer=setTimeout(()=>reject(Error("Panel presence unavailable")),1200);timer.unref();})]);
export async function writeCallingPanelPresence(actor:CallActor,panelId:string,ready:boolean){actor=await fresh(actor);try{const redis=await bounded(getRedis()),key=presenceKey(actor.tenantId!),member=`${actor.userId!}:${panelId}`;if(ready)await bounded(redis.zAdd(key,{score:Date.now()+90000,value:member}));else await bounded(redis.zRem(key,member));await bounded(redis.expire(key,120));return{known:true};}catch{return{known:false};}}
let presenceRecoveryAt=Date.now();
export async function readCallingPanelPresence(tenantId:string,now=Date.now()){
 try{
  const redis=await bounded(getRedis()),key=presenceKey(tenantId),generationKey=`${key}:generation`;
  const epoch=await bounded(redis.get(generationKey));
  if(!epoch || !/^\d+$/.test(epoch)){await bounded(redis.set(generationKey,String(now),{NX:true}));return{known:false,userIds:new Set<string>()};}
  await bounded(redis.zRemRangeByScore(key,0,now));const entries=await bounded(redis.zRange(key,0,10000));
  return{known:entries.length<=10000 && now-Number(epoch)>=90000 && now-presenceRecoveryAt>=90000,userIds:new Set(entries.map(value=>value.split(":")[0]))};
 }catch{presenceRecoveryAt=now;return{known:false,userIds:new Set<string>()};}
}

export interface CallingCandidate { userId:string;teamId:string|null;workforce:unknown }
export async function queueUnattendedCall(call:WhatsAppCallSession,source:CallingCandidate[]|(()=>Promise<CallingCandidate[]>),now=new Date()){
 if(!call.wabaNumberId)return;
 const row=await prisma.whatsAppCallingPolicy.findFirst({where:{tenantId:call.tenantId,wabaNumberId:call.wabaNumberId,phoneNumberId:call.phoneNumberId,wabaId:call.wabaId}});
 const active=policyConfig(row?.activeConfig);if(!active || active.unattended!=="DECLINE")return;
 const candidates=typeof source==="function"?await source():source;
 const pending=policyConfig(row?.pendingConfig),configs=[active,...(pending?[pending]:[])];
 const prefs=await prisma.whatsAppCallRingPreference.findMany({where:{tenantId:call.tenantId,wabaNumberId:call.wabaNumberId,userId:{in:candidates.map(candidate=>candidate.userId)},ringEnabled:false},select:{userId:true}});
 const eligible=candidates.filter(candidate=>{
  const workforce=normalizeAgentWorkforceConfig(candidate.workforce);
  return !prefs.some(pref=>pref.userId===candidate.userId) && configs.every(config=>policyOpen(config,now) && policyRoutesTo(config,candidate)) && workforce.availability==="AVAILABLE" && workforce.acceptsNewAssignments && isWithinAgentShift(workforce,now) && !isAgentOnTimeOff(workforce,now);
 });
 if(eligible.length){const presence=await readCallingPanelPresence(call.tenantId,now.getTime());if(!presence.known || eligible.some(candidate=>presence.userIds.has(candidate.userId)))return;}
 await prisma.whatsAppCallSession.updateMany({where:{id:call.id,tenantId:call.tenantId,status:"RINGING",claimedById:null},data:{status:"ENDING",endReason:"policy_unavailable",endRequestedAt:now,operationAt:null,offerEncrypted:null,answerEncrypted:null}});
}
