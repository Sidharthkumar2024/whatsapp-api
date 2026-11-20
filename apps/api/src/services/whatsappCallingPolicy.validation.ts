import { z } from "zod";
import { CALLING_DAYS, type CallingPolicyConfig, type CallingDailyRange, type CallingMetaSnapshot } from "@nexaflow/shared";
import { getZonedDayMinute, isValidTimezone, zonedDate } from "./businessHours.service";
const time=z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
const date=z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value=>{const d=new Date(`${value}T00:00:00Z`);return Number.isFinite(d.getTime()) && d.toISOString().slice(0,10) === value;},"Use a real calendar date.");
export const callingPolicySchema=z.object({
 mode:z.enum(["ANYTIME","BUSINESS_HOURS","CUSTOM"]),timezone:z.string().min(1).max(100).refine(isValidTimezone,"Choose a valid timezone."),
 weekly:z.array(z.object({day:z.number().int().min(0).max(6),open:time,close:time}).strict()).max(14),
 closedDates:z.array(date).max(20),iconVisible:z.boolean(),routing:z.enum(["EVERYONE","TEAM","AGENTS"]),teamId:z.string().min(1).max(64).nullable(),agentIds:z.array(z.string().min(1).max(64)).max(200),unattended:z.enum(["RING","DECLINE"]),
}).strict().superRefine((value,ctx)=>{
 const issue=(path:(string|number)[],message:string)=>ctx.addIssue({code:"custom",path,message});
 for(let day=0;day<7;day++){
  const ranges=value.weekly.filter(range=>range.day===day).sort((a,b)=>a.open.localeCompare(b.open));
  if(ranges.length>2)issue(["weekly"],"Use at most two time ranges per day.");
  ranges.forEach((range,index)=>{if(range.open>=range.close)issue(["weekly"],"Opening time must be before closing time; overnight ranges cannot be sent to Meta.");if(index && ranges[index-1].close>range.open)issue(["weekly"],"Time ranges must not overlap.");});
 }
 if(value.mode!=="ANYTIME" && !value.weekly.length)issue(["weekly"],"Choose at least one open time range.");
 if(new Set(value.closedDates).size!==value.closedDates.length)issue(["closedDates"],"Remove duplicate closed dates.");
 if(value.routing==="TEAM" && !value.teamId)issue(["teamId"],"Choose a team.");
 if(value.routing!=="TEAM" && value.teamId)issue(["teamId"],"Only team routing accepts a team.");
 if(value.routing==="AGENTS" && !value.agentIds.length)issue(["agentIds"],"Choose at least one member.");
 if(value.routing!=="AGENTS" && value.agentIds.length)issue(["agentIds"],"Only selected-member routing accepts member IDs.");
 if(new Set(value.agentIds).size!==value.agentIds.length)issue(["agentIds"],"Remove duplicate members.");
});
export function defaultCallingPolicy(timezone="UTC"):CallingPolicyConfig{return{mode:"ANYTIME",timezone,weekly:[1,2,3,4,5].map(day=>({day,open:"09:00",close:"17:00"})),closedDates:[],iconVisible:true,routing:"EVERYONE",teamId:null,agentIds:[],unattended:"RING"};}
export function policyConfig(value:unknown):CallingPolicyConfig|null{const parsed=callingPolicySchema.safeParse(value);return parsed.success?parsed.data:null;}
export function sortedRanges(ranges:CallingDailyRange[]){return[...ranges].sort((a,b)=>a.day-b.day || a.open.localeCompare(b.open));}
export function policyOpen(config:CallingPolicyConfig,now:Date):boolean{
 const day=getZonedDayMinute(config.timezone,now),date=zonedDate(config.timezone,now);
 if(!day || !date || config.closedDates.includes(date))return false;
 if(config.mode==="ANYTIME")return true;
 const minute=(value:string)=>Number(value.slice(0,2))*60+Number(value.slice(3));
 return config.weekly.some(range=>range.day===day.dayIndex && day.minutes>=minute(range.open) && day.minutes<minute(range.close));
}
export function metaHours(config:CallingPolicyConfig,snapshot:CallingMetaSnapshot){
 const weekly=config.weekly.length ? config.weekly : snapshot.hours.weekly.length ? snapshot.hours.weekly : defaultCallingPolicy(config.timezone).weekly;
 return{status:config.mode==="ANYTIME"?"DISABLED":"ENABLED",timezone_id:config.timezone,weekly_operating_hours:sortedRanges(weekly).map(range=>({day_of_week:CALLING_DAYS[range.day],open_time:range.open.replace(":",""),close_time:range.close.replace(":","")})),holiday_schedule:snapshot.hours.holidays};
}
export function metaMatches(config:CallingPolicyConfig,snapshot:CallingMetaSnapshot):boolean{
 if(config.iconVisible!==snapshot.iconVisible || (config.mode!=="ANYTIME")!==snapshot.hours.enabled)return false;
 // Disabled hours are genuinely24/7. Meta can omit inactive timezone/weekly fields;
 // the chosen local timezone still governs Nexa Flow closed dates, without inventing a remote echo.
 if(config.mode==="ANYTIME")return true;
 const canonical=(value:string)=>{try{return new Intl.DateTimeFormat("en",{timeZone:value}).resolvedOptions().timeZone;}catch{return null;}};
 return canonical(config.timezone)===canonical(snapshot.hours.timezone) && JSON.stringify(sortedRanges(config.weekly))===JSON.stringify(sortedRanges(snapshot.hours.weekly));
}

/** Form/runtime baseline from verified owned fields; Meta holiday overrides remain separate. */
export function policyFromMeta(snapshot:CallingMetaSnapshot|null,timezone="UTC"):CallingPolicyConfig{
 const config=defaultCallingPolicy(snapshot?.hours.timezone||timezone);
 if(!snapshot)return config;
 return {...config,iconVisible:snapshot.iconVisible,mode:snapshot.hours.enabled?"CUSTOM":"ANYTIME",weekly:snapshot.hours.weekly.length?snapshot.hours.weekly:config.weekly};
}
