import { afterEach, describe, expect, it, vi } from "vitest";
const m=vi.hoisted(()=>({update:vi.fn(),find:vi.fn(),number:vi.fn(),users:vi.fn()}));
vi.mock("@nexaflow/db",()=>({prisma:{whatsAppCallSession:{updateMany:m.update,findMany:m.find},wabaNumber:{findFirst:m.number},user:{findMany:m.users}}}));
vi.mock("../middleware/auth",()=>({customRoleRules:vi.fn()}));
vi.mock("./conversationAccess",()=>({conversationAssignmentScope:vi.fn()}));
vi.mock("./wabaNumber.service",()=>({resolveNumberCredentials:vi.fn()}));
vi.mock("../lib/realtime",()=>({emitWhatsAppCallRefresh:vi.fn()}));
vi.mock("./audit.service",()=>({logAudit:vi.fn()}));
import {startWhatsAppCallWorker,stopWhatsAppCallWorker} from "./whatsappCalling.service";
afterEach(()=>{stopWhatsAppCallWorker();vi.useRealTimers();vi.unstubAllGlobals();vi.clearAllMocks();});
describe("Calling expiry independent of provider latency",()=>{
 it("continues purging expired SDP while termination is still waiting, even with new calls disabled",async()=>{
  process.env.WHATSAPP_CALLING_ENABLED="false";vi.useFakeTimers();
  m.update.mockResolvedValue({count:1});m.find.mockResolvedValueOnce([{id:"call",tenantId:"tenant",wabaNumberId:"number",phoneNumberId:"phone",wabaId:"waba",providerCallId:"provider",status:"ENDING",operationAt:null,connectedAt:null}]).mockResolvedValue([]);
  m.number.mockResolvedValue({accessToken:"offline-token",isPrimary:false});m.users.mockResolvedValue([]);
  let release!:(response:Response)=>void;
  const pending=new Promise<Response>(resolve=>{release=resolve;});const fetchMock=vi.fn().mockReturnValue(pending);vi.stubGlobal("fetch",fetchMock);
  startWhatsAppCallWorker();await vi.advanceTimersByTimeAsync(5000);expect(fetchMock).toHaveBeenCalledTimes(1);
  const purges=()=>m.update.mock.calls.filter(([query])=>query.data.offerEncrypted === null && query.where.sdpExpiresAt);
  expect(purges()).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(15000);expect(purges()).toHaveLength(4);expect(fetchMock).toHaveBeenCalledTimes(1);
  release(Response.json({success:true}));await vi.advanceTimersByTimeAsync(0);
 });
});
