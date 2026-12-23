import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import type { Server } from "node:http";
const m = vi.hoisted(() => ({ fresh: vi.fn(), list: vi.fn(), history: vi.fn(), read: vi.fn(), claim: vi.fn(), pre: vi.fn(), accept: vi.fn(), end: vi.fn(), heartbeat: vi.fn(), status: vi.fn() }));
vi.mock("../middleware/auth", () => ({
  requireAuth: (req: any, _res: any, next: any) => { if (!req.headers.authorization) return next(Object.assign(Error("Sign in"),{statusCode:401})); Object.assign(req,{userId:"user",tenantId:"tenant",userRole:req.headers["x-role"] ?? "AGENT",actorUserId:req.headers["x-support"]}); next(); },
  requireTenantScope: (_req: any,_res: any,next: any) => next(),
}));
vi.mock("../services/whatsappCalling.service", async importOriginal => {
  const actual = await importOriginal<typeof import("../services/whatsappCalling.service")>();
  return { whatsAppCallHistoryQuerySchema: actual.whatsAppCallHistoryQuerySchema, whatsAppCallingEnabled: () => process.env.WHATSAPP_CALLING_ENABLED === "true", currentCallActor: m.fresh, listWhatsAppCallHistory:m.history, listWhatsAppCalls:m.list, readWhatsAppCall:m.read, claimWhatsAppCall:m.claim, preAcceptWhatsAppCall:m.pre, acceptWhatsAppCall:m.accept, endWhatsAppCall:m.end, heartbeatWhatsAppCall:m.heartbeat };
});
vi.mock("../services/numberManagement.service", () => ({ numberCallingSettings:m.status }));
vi.mock("../services/whatsappCallingPolicy.service",()=>({assertFreshCallingNumberScope:(req:unknown)=>m.fresh(req),getCallingPolicy:vi.fn(),recheckCallingPolicy:vi.fn(),saveCallingPolicy:vi.fn(),setOwnCallRing:vi.fn(),writeCallingPanelPresence:vi.fn()}));
import router from "./whatsapp-calls.routes";
import { assertChannelAvailable } from "../services/channelAvailability.service";
let server: Server, origin: string;
async function request(path: string, body?: unknown, headers: Record<string,string> = {}) { return fetch(origin+path,{method:body === undefined ? "GET":"POST",headers:{Authorization:"Bearer route-test","Content-Type":"application/json",...headers},...(body === undefined ? {} : {body:JSON.stringify(body)})}); }
describe("WhatsApp Calling HTTP boundaries", () => {
  it("blocks new call controls while channel rollout is off but permits existing-call cleanup", async () => {
    vi.mocked(assertChannelAvailable).mockRejectedValueOnce(Object.assign(new Error("Channel disabled"), { statusCode: 403 }));
    expect((await request("/call/claim", {})).status).toBe(403); expect(m.claim).not.toHaveBeenCalled();
    expect((await request("/call/end", {})).status).toBe(200); expect(m.end).toHaveBeenCalled();
  });
  beforeAll(async () => { const app=express(); app.use(express.json(),router); app.use((error:any,_req:any,res:any,_next:any)=>res.status(error.statusCode ?? (error.name === "ZodError" ? 400:500)).json({success:false})); server=app.listen(0,"127.0.0.1"); await new Promise<void>(resolve=>server.once("listening",resolve)); origin=`http://127.0.0.1:${(server.address() as {port:number}).port}`; });
  afterAll(async()=>{await new Promise<void>(resolve=>server.close(()=>resolve()));});
  beforeEach(()=>{vi.clearAllMocks(); process.env.WHATSAPP_CALLING_ENABLED="true"; delete process.env.WHATSAPP_CALL_ICE_SERVERS_JSON; m.fresh.mockImplementation(async(req:any)=>{if(req.actorUserId)throw Error("Support");return req;}); m.claim.mockResolvedValue({claimToken:"a".repeat(43),offer:{type:"offer",sdp:"private-offer"}});m.list.mockResolvedValue({calls:[],numbers:[]});m.pre.mockResolvedValue({status:"PRE_ACCEPTED"});m.accept.mockResolvedValue({status:"CONNECTED"});m.end.mockResolvedValue({ended:true}); });
  it("defaults discovery off and blocks controls without provider calls",async()=>{delete process.env.WHATSAPP_CALLING_ENABLED;expect(await(await request("/discovery")).json()).toEqual({success:true,data:{enabled:false}});expect((await request("/call/claim",{})).status).toBe(404);expect(m.claim).not.toHaveBeenCalled();});
  it("withholds TURN credentials if current DB authority was revoked",async()=>{process.env.WHATSAPP_CALL_ICE_SERVERS_JSON='[{"urls":"turn:operator.example.test","credential":"private-credential"}]';m.fresh.mockRejectedValue(Error("Revoked"));expect(await(await request("/discovery")).json()).toEqual({success:true,data:{enabled:false}});});
  it("never lets support sessions discover or control calls",async()=>{expect(await(await request("/discovery",undefined,{"x-support":"operator"})).json()).toMatchObject({data:{enabled:false}});expect((await request("/call/claim",{},{"x-support":"operator"})).status).toBe(403);expect(m.claim).not.toHaveBeenCalled();});
  it("does not expose call/SDP responses to caches",async()=>{const response=await request("/call/claim",{});expect(response.status).toBe(200);expect(response.headers.get("cache-control")).toBe("no-store");expect(m.claim.mock.calls[0][1]).toBe("call");});
  it("rejects invalid claim tokens or client supplied identity fields",async()=>{expect((await request("/call/accept",{claimToken:"invalid"})).status).toBe(400);expect((await request("/call/accept",{claimToken:"a".repeat(43),phoneNumberId:"other-number"})).status).toBe(400);expect(m.accept).not.toHaveBeenCalled();});
  it("allows only WABA_CONFIGURE roles to check number state",async()=>{expect((await request("/numbers/n/status")).status).toBe(403);m.status.mockResolvedValue({enabled:true});expect((await request("/numbers/n/status",undefined,{"x-role":"BUSINESS_ADMIN"})).status).toBe(200);expect(m.status).toHaveBeenCalledWith("tenant","n");});
  it("rechecks fresh authority before checking Meta number status",async()=>{m.fresh.mockRejectedValue(Object.assign(Error("Revoked"),{statusCode:403}));expect((await request("/numbers/n/status",undefined,{"x-role":"BUSINESS_ADMIN"})).status).toBe(403);expect(m.status).not.toHaveBeenCalled();});

  it("routes read-only history before the individual-call route and retains no-store", async () => {
    m.history.mockResolvedValue({ calls: [], numbers: [], page: 2, pageSize: 10, total: 12, totalPages: 2 });
    const response = await request("/history?page=2&pageSize=10&status=MISSED");
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(m.history).toHaveBeenCalledWith(expect.objectContaining({ tenantId: "tenant", userId: "user" }), { page: 2, pageSize: 10, status: "MISSED" });
    expect(m.read).not.toHaveBeenCalled(); expect(m.claim).not.toHaveBeenCalled();
  });
  it("rejects malformed, duplicate, unknown or unbounded history queries before history reads", async () => {
    for (const query of ["page=0", "page=2&page=3", "pageSize=101", "status=CONNECTED", "from=2026-02-30T00:00:00Z", "from=2026-12-16T00:00:00Z&to=2026-12-15T00:00:00Z", "tenantId=foreign", "numberId=%3Cscript%3E"]) {
      expect((await request(`/history?${query}`)).status, query).toBe(400);
    }
    expect(m.history).not.toHaveBeenCalled();
  });
  it("keeps history behind rollout, channel availability and support-session boundaries", async () => {
    delete process.env.WHATSAPP_CALLING_ENABLED;
    expect((await request("/history")).status).toBe(404);
    process.env.WHATSAPP_CALLING_ENABLED="true";
    expect((await request("/history", undefined, { "x-support": "operator" })).status).toBe(403);
    vi.mocked(assertChannelAvailable).mockRejectedValueOnce(Object.assign(new Error("Channel disabled"), { statusCode: 403 }));
    expect((await request("/history")).status).toBe(403);
    expect(m.history).not.toHaveBeenCalled();
  });

});

// Existing calling fixtures model an enabled channel; rollout denial is tested separately.
vi.mock("../services/channelAvailability.service", () => ({ assertChannelAvailable: vi.fn(async () => {}) }));
