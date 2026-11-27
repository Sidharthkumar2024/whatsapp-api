import { describe, expect, it } from "vitest";
import { callingPolicySchema, defaultCallingPolicy, metaHours, metaMatches, policyOpen } from "./whatsappCallingPolicy.validation";
import { parseCallingMeta } from "./whatsappCallingPolicy.service";
const config=()=>defaultCallingPolicy("UTC");
describe("Calling hours and Meta configuration contract",()=>{
 it("validates timezone, two non-overlapping same-day shifts and real closed dates",()=>{
  const value={...config(),mode:"CUSTOM",weekly:[{day:1,open:"09:00",close:"12:00"},{day:1,open:"13:00",close:"17:00"}],closedDates:["2026-12-25"]};
  expect(callingPolicySchema.safeParse(value).success).toBe(true);
  expect(callingPolicySchema.safeParse({...value,timezone:"Unknown/City"}).success).toBe(false);
  expect(callingPolicySchema.safeParse({...value,weekly:[...value.weekly,{day:1,open:"18:00",close:"19:00"}]}).success).toBe(false);
  expect(callingPolicySchema.safeParse({...value,weekly:[{day:1,open:"09:00",close:"14:00"},{day:1,open:"13:00",close:"17:00"}]}).success).toBe(false);
  expect(callingPolicySchema.safeParse({...value,weekly:[{day:1,open:"22:00",close:"02:00"}]}).success).toBe(false);
  expect(callingPolicySchema.safeParse({...value,closedDates:["2026-02-31"]}).success).toBe(false);
  expect(callingPolicySchema.safeParse({...value,closedDates:Array.from({length:21},(_,i)=>`2026-12-${String(i+1).padStart(2,"0")}`)}).success).toBe(false);
 });
 it("evaluates local dates and DST using the configured timezone, including anytime closures",()=>{
  expect(policyOpen({...config(),timezone:"Asia/Kolkata",closedDates:["2026-11-21"]},new Date("2026-11-20T19:00:00Z"))).toBe(false);
  const value={...config(),mode:"CUSTOM" as const,timezone:"America/New_York",weekly:[{day:0,open:"01:00",close:"02:00"}]};
  expect(policyOpen(value,new Date("2026-11-01T05:30:00Z"))).toBe(true);expect(policyOpen(value,new Date("2026-11-01T06:30:00Z"))).toBe(true);expect(policyOpen(value,new Date("2026-11-01T07:30:00Z"))).toBe(false);
 });
 it("preserves Meta holiday overrides without pretending local closed dates are Meta opening hours",()=>{
  const read=parseCallingMeta({calling:{status:"ENABLED",call_icon_visibility:"DEFAULT",call_hours:{status:"DISABLED",timezone_id:"UTC",weekly_operating_hours:[],holiday_schedule:[{date:"2026-12-25",start_time:"1000",end_time:"1200"}]},sip:{status:"DISABLED",servers:[{hostname:"sip.example.test",sip_user_password:"PRIVATE-SIP-SECRET"}]},voicemail:{status:"ENABLED",audio:{default:{announcement_media_id:"media-id"}}}}});
  expect(JSON.stringify(read)).not.toContain("PRIVATE-SIP-SECRET");expect(JSON.stringify(read.snapshot)).not.toContain("sip.example.test");
  expect(metaHours({...config(),closedDates:["2026-12-26"]},read.snapshot).holiday_schedule).toEqual([{date:"2026-12-25",start_time:"1000",end_time:"1200"}]);
  expect(metaMatches(config(),read.snapshot)).toBe(true);
 });
});
