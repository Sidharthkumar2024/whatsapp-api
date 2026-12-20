import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@nexaflow/db";
import { Permissions, UserRole } from "@nexaflow/shared";
const mocks = vi.hoisted(() => ({ credentials: vi.fn(), emit: vi.fn(), audit: vi.fn() }));
vi.mock("./wabaNumber.service", () => ({ resolveNumberCredentials: mocks.credentials }));
vi.mock("../lib/realtime", () => ({ emitWhatsAppCallRefresh: mocks.emit }));
vi.mock("./audit.service", () => ({ logAudit: mocks.audit }));
import { callHistory, acceptWhatsAppCall, claimWhatsAppCall, endWhatsAppCall, ingestWhatsAppCalls, listWhatsAppCalls, preAcceptWhatsAppCall, sweepWhatsAppCalls } from "./whatsappCalling.service";
const configured = process.env.CALLING_TEST_DATABASE_URL;
const suite = configured ? describe : describe.skip;
const offer = "v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n";
const namespace = "calling-" + randomUUID();
const tenantId = namespace + "-tenant"; const otherTenantId = namespace + "-other";
const userId = namespace + "-admin"; const agentId = namespace + "-agent";
const numberId = namespace + "-number"; const phoneNumberId = namespace + "-phone";
const wabaId = namespace + "-waba"; const conversationId = namespace + "-chat";
const actor = { tenantId, userId, userRole: UserRole.BUSINESS_ADMIN };
function event(id = randomUUID(), kind = "connect", extra: Record<string, unknown> = {}) { return { messaging_product: "whatsapp", metadata: { phone_number_id: phoneNumberId }, calls: [{ id, event: kind, timestamp: String(Math.floor(Date.now()/1000)), from: "919876543210", session: { sdp_type: "offer", sdp: offer }, ...extra }] }; }
async function ring() { return (await ingestWhatsAppCalls(wabaId, event()))[0]; }

suite("WhatsApp Calls real isolated Postgres lifecycle", () => {
  beforeAll(async () => {
    const url = new URL(configured!);
    if (!["127.0.0.1", "localhost"].includes(url.hostname) || !url.pathname.startsWith("/nexaflow_calling_test_") || process.env.DATABASE_URL !== configured) throw Error("Isolated Calling DB guard failed");
    process.env.WHATSAPP_CALLING_ENABLED = "true";
    process.env.TENANT_TOKEN_ENCRYPTION_KEY = "calling-tests-only-encryption-key-with-32-characters";
    await prisma.tenant.createMany({ data: [{ id: tenantId, name: "Calling test", type: "DIRECT", wabaPhoneNumber: phoneNumberId, wabaId, wabaAccessToken: "offline-provider-token" }, { id: otherTenantId, name: "Other Calling test", type: "DIRECT" }] });
    await prisma.user.createMany({ data: [{ id: userId, tenantId, name: "Admin", email: `${namespace}@example.test`, password: "not-a-live-password", role: "BUSINESS_ADMIN", status: "ACTIVE" }, { id: agentId, tenantId, name: "Agent", email: `${namespace}-agent@example.test`, password: "not-a-live-password", role: "AGENT", status: "ACTIVE" }] });
    await prisma.wabaNumber.create({ data: { id: numberId, tenantId, phoneNumberId, wabaId, isPrimary: true } });
    const contact = await prisma.contact.create({ data: { tenantId, phoneNumber: "+919876543210", name: "Caller", tags: [] } });
    await prisma.conversation.create({ data: { id: conversationId, tenantId, contactId: contact.id, wabaNumberId: numberId, agentId, channel: "WHATSAPP" } });
  });
  beforeEach(async () => {
    await prisma.whatsAppCallSession.deleteMany({ where: { tenantId } });
    vi.clearAllMocks();
    mocks.credentials.mockResolvedValue({ phoneNumberId, status: "ACTIVE", accessToken: "offline-provider-token" });
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => Response.json({ success: true })));
  });
  afterAll(async () => { vi.unstubAllGlobals(); await prisma.tenant.deleteMany({ where: { id: { in: [tenantId, otherTenantId] } } }); await prisma.$disconnect(); });
  it("pages equal timestamps within the current scope, without signalling data", async () => {
    const stamp = new Date("2026-04-10T06:30:00Z");
    await prisma.whatsAppCallSession.createMany({ data: Array.from({length:52}, (_, i) => ({
      tenantId, phoneNumberId, wabaId, wabaNumberId: numberId, providerCallId: randomUUID(),
      createdAt: stamp, providerEventAt: stamp, sdpExpiresAt: stamp, status: i === 51 ? "FAILED" : "MISSED",
      offerEncrypted: "never-return-this",
    })) });
    const first = await callHistory(actor, { status: "MISSED", from: stamp.toISOString() });
    expect(first.calls).toHaveLength(50);
    expect(first.next).toBeTruthy();
    const last = await callHistory(actor, { ...first.next, status: "MISSED" });
    expect(last.next).toBeNull();
    expect(new Set([...first.calls, ...last.calls].map(x => x.id)).size).toBe(51);
    expect(JSON.stringify(first)).not.toContain("never-return-this");
    expect((await callHistory(actor, { until: stamp.toISOString() })).calls).toEqual([]);
    expect((await callHistory(actor, { numberId: "other" })).calls).toEqual([]);
    await expect(callHistory({ ...actor, tenantId: otherTenantId }, {})).rejects.toMatchObject({statusCode:403});
    expect(fetch).not.toHaveBeenCalled();
  });
  it("persists encrypted offer once, binds exact WABA, number and existing chat", async () => {
    const value = event();
    expect(await ingestWhatsAppCalls("wrong-waba", value)).toEqual([]);
    const [call] = await ingestWhatsAppCalls(wabaId, value);
    await ingestWhatsAppCalls(wabaId, value);
    expect(await prisma.whatsAppCallSession.count({ where: { tenantId } })).toBe(1);
    expect(call.conversationId).toBe(conversationId);
    expect(call.offerEncrypted).not.toContain("v=0");
    const list = await listWhatsAppCalls(actor);
    expect(JSON.stringify(list)).not.toMatch(/Encrypted|claimTokenHash|v=0|offline-provider-token/);
    await expect(listWhatsAppCalls({ tenantId: otherTenantId, userId, userRole: UserRole.BUSINESS_ADMIN })).rejects.toMatchObject({ statusCode: 403 });
  });
  it("makes only one concurrent claim succeed, including two tabs of the same user", async () => {
    const call = await ring();
    const results = await Promise.allSettled([claimWhatsAppCall(actor, call.id), claimWhatsAppCall(actor, call.id)]);
    expect(results.filter(r => r.status === "fulfilled")).toHaveLength(1);
    expect(results.filter(r => r.status === "rejected")).toHaveLength(1);
    const saved = await prisma.whatsAppCallSession.findUniqueOrThrow({ where: { id: call.id } });
    expect(saved.status).toBe("CLAIMED");
    const winner = results.find(r => r.status === "fulfilled") as PromiseFulfilledResult<{ claimToken: string }>;
    expect(saved.claimTokenHash).not.toBe(winner.value.claimToken);
    await expect(preAcceptWhatsAppCall(actor, call.id, "a".repeat(43), offer)).rejects.toMatchObject({ statusCode: 403 });
  });
  it("keeps assigned chat and number access additive to the explicit permission", async () => {
    const call = await ring();
    const agent = { tenantId, userId: agentId, userRole: UserRole.AGENT };
    expect((await listWhatsAppCalls(agent)).calls).toHaveLength(1);
    await expect(claimWhatsAppCall({ ...agent, userId }, call.id)).rejects.toMatchObject({ statusCode: 403 });
    const permissions = [Permissions.WHATSAPP_CALL_ANSWER, Permissions.CONVERSATION_READ, Permissions.CONVERSATION_REPLY];
    const role = await prisma.customRole.create({ data: { tenantId, name: "Calling restricted", baseRole: "AGENT", permissions, chatScope: "assigned", numberIds: ["unrelated-number"] } });
    await prisma.user.update({ where: { id: agentId }, data: { customRoleId: role.id } });
    try { await expect(listWhatsAppCalls(agent)).resolves.toMatchObject({ calls: [] }); }
    finally { await prisma.user.update({ where: { id: agentId }, data: { customRoleId: null } }); await prisma.customRole.delete({ where: { id: role.id } }); }
    await expect(claimWhatsAppCall({ ...actor, actorUserId: "support" }, call.id)).rejects.toMatchObject({ statusCode: 403 });
  });
  it("keeps phone-less callers standalone and invisible to agents", async () => {
    const [call] = await ingestWhatsAppCalls(wabaId, event(randomUUID(), "connect", { from: undefined, from_user_id: "bsuid-123" }));
    expect(call.callerPhone).toBeNull(); expect(call.conversationId).toBeNull();
    expect((await listWhatsAppCalls({ tenantId, userId: agentId, userRole: UserRole.AGENT })).calls).toEqual([]);
    expect((await listWhatsAppCalls(actor)).calls).toHaveLength(1);
  });
  it("never resurrects terminate-before-connect or a stale connect", async () => {
    const id = randomUUID(); await ingestWhatsAppCalls(wabaId, event(id, "terminate"));
    await ingestWhatsAppCalls(wabaId, event(id));
    const call = await prisma.whatsAppCallSession.findUniqueOrThrow({ where: { providerCallId: id } });
    expect(call.status).toBe("MISSED"); expect(call.offerEncrypted).toBeNull();
    expect(await ingestWhatsAppCalls(wabaId, event(randomUUID(), "connect", { timestamp: String(Math.floor(Date.now()/1000) - 61) }))).toEqual([]);
  });
  it("connects only after both authoritative confirmations and clears SDP", async () => {
    const call = await ring(); const claim = await claimWhatsAppCall(actor, call.id);
    await preAcceptWhatsAppCall(actor, call.id, claim.claimToken, offer);
    expect((await prisma.whatsAppCallSession.findUniqueOrThrow({ where: { id: call.id } })).status).toBe("PRE_ACCEPTED");
    expect(await acceptWhatsAppCall(actor, call.id, claim.claimToken)).toEqual({ status: "CONNECTED" });
    const saved = await prisma.whatsAppCallSession.findUniqueOrThrow({ where: { id: call.id } });
    expect(saved.offerEncrypted).toBeNull(); expect(saved.answerEncrypted).toBeNull();
    const bodies = (fetch as ReturnType<typeof vi.fn>).mock.calls.map(args => JSON.parse(args[1].body));
    expect(bodies.map(b => b.action)).toEqual(["pre_accept", "accept"]);
    expect(bodies[0].session).toEqual(bodies[1].session);
  });
  it("fails closed on an ambiguous Meta acceptance, never offers a second answer", async () => {
    const call = await ring(); const claim = await claimWhatsAppCall(actor, call.id);
    await preAcceptWhatsAppCall(actor, call.id, claim.claimToken, offer);
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("network timeout")));
    await expect(acceptWhatsAppCall(actor, call.id, claim.claimToken)).rejects.toThrow("timeout");
    const saved = await prisma.whatsAppCallSession.findUniqueOrThrow({ where: { id: call.id } });
    expect(saved.status).toBe("ENDING"); expect(saved.answerEncrypted).toBeNull();
    await expect(claimWhatsAppCall(actor, call.id)).rejects.toMatchObject({ statusCode: 409 });
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => Response.json({ success: true })));
    await sweepWhatsAppCalls();
    expect((await prisma.whatsAppCallSession.findUniqueOrThrow({ where: { id: call.id } })).status).toBe("MISSED");
  });
  it("expires encrypted SDP and terminates an abandoned claimed call durably", async () => {
    const call = await ring(); await claimWhatsAppCall(actor, call.id);
    await sweepWhatsAppCalls(new Date(Date.now() + 61_000));
    const saved = await prisma.whatsAppCallSession.findUniqueOrThrow({ where: { id: call.id } });
    expect(saved.status).toBe("MISSED"); expect(saved.offerEncrypted).toBeNull(); expect(saved.claimTokenHash).toBeNull();
    const chat = await prisma.conversation.findUniqueOrThrow({ where: { id: conversationId } });
    expect(chat.lastInboundAt).toBeNull();
  });
  it("does not send provider actions after receiving-number identity was rebound", async () => {
    const call = await ring(); const claim = await claimWhatsAppCall(actor, call.id);
    await prisma.wabaNumber.update({ where: { id: numberId }, data: { phoneNumberId: phoneNumberId + "-replacement" } });
    try { await expect(preAcceptWhatsAppCall(actor, call.id, claim.claimToken, offer)).rejects.toMatchObject({ statusCode: 409 }); expect(fetch).not.toHaveBeenCalled(); }
    finally { await prisma.wabaNumber.update({ where: { id: numberId }, data: { phoneNumberId } }); }
  });
  it("retains an unconfirmed hangup for worker retry instead of reporting false success", async () => {
    const call = await ring(); const claim = await claimWhatsAppCall(actor, call.id);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ success: false })));
    expect(await endWhatsAppCall(actor, call.id, claim.claimToken)).toEqual({ ended: false });
    expect((await prisma.whatsAppCallSession.findUniqueOrThrow({ where: { id: call.id } })).status).toBe("ENDING");
  });
  it("enforces fresh permission revocation despite a previously authorized request", async () => {
    const call = await ring();
    const role = await prisma.customRole.create({ data: { tenantId,name:"Old custom role",baseRole:"AGENT",permissions:[Permissions.CONVERSATION_READ,Permissions.CONVERSATION_REPLY],chatScope:"assigned" } });
    await prisma.user.update({where:{id:agentId},data:{customRoleId:role.id}});
    try { await expect(claimWhatsAppCall({tenantId,userId:agentId,userRole:UserRole.AGENT},call.id)).rejects.toMatchObject({statusCode:403}); }
    finally { await prisma.user.update({where:{id:agentId},data:{customRoleId:null}});await prisma.customRole.delete({where:{id:role.id}}); }
  });
  it("allows only one winner when two different permitted people answer", async () => {
    const call=await ring();
    const results=await Promise.allSettled([claimWhatsAppCall(actor,call.id),claimWhatsAppCall({tenantId,userId:agentId,userRole:UserRole.AGENT},call.id)]);
    expect(results.filter(result=>result.status === "fulfilled")).toHaveLength(1);
    const saved=await prisma.whatsAppCallSession.findUniqueOrThrow({where:{id:call.id}});
    expect([userId,agentId]).toContain(saved.claimedById);
  });
  it("preserves rejected state across repeated, out-of-order provider termination", async () => {
    const call=await ring();expect(await endWhatsAppCall(actor,call.id)).toEqual({ended:true});
    await ingestWhatsAppCalls(wabaId,event(call.providerCallId,"terminate",{status:"Failed"}));
    await ingestWhatsAppCalls(wabaId,event(call.providerCallId,"terminate",{timestamp:String(Math.floor(Date.now()/1000)-20)}));
    const saved=await prisma.whatsAppCallSession.findUniqueOrThrow({where:{id:call.id}});
    expect(saved.status).toBe("REJECTED");expect(saved.endReason).toBe("operator_declined");
    expect(mocks.audit).toHaveBeenCalledWith(expect.objectContaining({userId,resourceId:call.id,newValues:{action:"reject",providerConfirmed:true}}));
  });
  it("cleans up exact-owned credentials after number disable and tenant suspension even with flag off", async () => {
    const call=await ring();await claimWhatsAppCall(actor,call.id);
    await prisma.wabaNumber.update({where:{id:numberId},data:{status:"DISABLED"}});
    await prisma.tenant.update({where:{id:tenantId},data:{status:"SUSPENDED"}});
    process.env.WHATSAPP_CALLING_ENABLED="false";
    try {
      await expect(listWhatsAppCalls(actor)).rejects.toMatchObject({statusCode:403});
      await sweepWhatsAppCalls(new Date(Date.now()+61000));
      const saved=await prisma.whatsAppCallSession.findUniqueOrThrow({where:{id:call.id}});
      expect(saved.status).toBe("MISSED");expect(saved.offerEncrypted).toBeNull();
      expect(JSON.parse((fetch as ReturnType<typeof vi.fn>).mock.calls[0][1].body).action).toBe("terminate");
    } finally {process.env.WHATSAPP_CALLING_ENABLED="true";await prisma.tenant.update({where:{id:tenantId},data:{status:"ACTIVE"}});await prisma.wabaNumber.update({where:{id:numberId},data:{status:"ACTIVE"}});}
  });
  it("bounds failed cleanup honestly when stored credentials disappear", async () => {
    const call=await ring();await claimWhatsAppCall(actor,call.id);
    await prisma.tenant.update({where:{id:tenantId},data:{wabaAccessToken:null}});
    try {
      await sweepWhatsAppCalls(new Date(Date.now()+61000));
      expect((await prisma.whatsAppCallSession.findUniqueOrThrow({where:{id:call.id}})).status).toBe("ENDING");
      await sweepWhatsAppCalls(new Date(Date.now()+362000));
      const saved=await prisma.whatsAppCallSession.findUniqueOrThrow({where:{id:call.id}});
      expect(saved.status).toBe("FAILED");expect(saved.endReason).toBe("termination_unconfirmed");expect(saved.offerEncrypted).toBeNull();
      expect(await endWhatsAppCall(actor,call.id)).toEqual({ended:false});
    } finally {await prisma.tenant.update({where:{id:tenantId},data:{wabaAccessToken:"offline-provider-token"}});}
  });

  it("retains older owned active calls beyond50newer history rows, including more than5owned calls",async()=>{
    const current=await ring();const old=new Date(Date.now()-600000);
    await prisma.whatsAppCallSession.update({where:{id:current.id},data:{status:"CONNECTED",claimedById:userId,connectedAt:old,createdAt:old,offerEncrypted:null}});
    await prisma.whatsAppCallSession.createMany({data:Array.from({length:56},(_,i)=>({tenantId,wabaNumberId:numberId,phoneNumberId,wabaId,providerCallId:randomUUID(),providerEventAt:new Date(),sdpExpiresAt:new Date(),status:i<5?"CONNECTED":"ENDED",claimedById:i<5?userId:null,connectedAt:i<5?old:null,createdAt:new Date(Date.now()-(i<5?300000+i:0))}))});
    const data=await listWhatsAppCalls(actor);
    expect(data.calls.some(call=>call.id===current.id)).toBe(true);
    expect(data.calls.filter(call=>call.claimedByMe && call.status==="CONNECTED")).toHaveLength(6);
    expect(data.calls).toHaveLength(56);expect(data.historyLimit).toBe(50);expect(data.ongoingLimit).toBe(10);
  });

  it("reconciles a known signed termination after disable/suspension without accepting new connects",async()=>{
    const session=await ring();await prisma.whatsAppCallSession.update({where:{id:session.id},data:{status:"CONNECTED",connectedAt:new Date()}});
    await prisma.wabaNumber.update({where:{id:numberId},data:{status:"DISABLED"}});await prisma.tenant.update({where:{id:tenantId},data:{status:"SUSPENDED"}});
    try{expect(await ingestWhatsAppCalls(wabaId,event())).toEqual([]);await ingestWhatsAppCalls(wabaId,event(session.providerCallId,"terminate"));const saved=await prisma.whatsAppCallSession.findUniqueOrThrow({where:{id:session.id}});expect(saved.status).toBe("ENDED");expect(saved.offerEncrypted).toBeNull();expect(await prisma.whatsAppCallSession.count({where:{tenantId}})).toBe(1);}
    finally{await prisma.tenant.update({where:{id:tenantId},data:{status:"ACTIVE"}});await prisma.wabaNumber.update({where:{id:numberId},data:{status:"ACTIVE"}});}
  });

});
