import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { Permissions, UserRole } from "@nexaflow/shared";
import { assertCallActor, parseCallEvent, validCallingSignature, validSdp } from "./whatsappCalling.service";
const offer = "v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n";
const actor = { userId: "u", tenantId: "t", userRole: UserRole.AGENT };

describe("WhatsApp call trust and permission boundaries", () => {
  it("requires a real signature even outside production", () => {
    const raw = Buffer.from('{"calls":[]}'); const secret = "test-app-secret";
    const signature = "sha256=" + createHmac("sha256", secret).update(raw).digest("hex");
    expect(validCallingSignature(raw, signature, secret)).toBe(true);
    expect(validCallingSignature(Buffer.from("changed"), signature, secret)).toBe(false);
    expect(validCallingSignature(raw, signature, undefined)).toBe(false);
    expect(validCallingSignature(raw, signature, "meta_app_secret_placeholder")).toBe(false);
    expect(validCallingSignature(raw, "sha256=x", secret)).toBe(false);
  });
  it("does not grant the new permission to existing custom roles implicitly", () => {
    expect(() => assertCallActor(actor)).not.toThrow();
    const customRole = { permissions: [Permissions.CONVERSATION_READ, Permissions.CONVERSATION_REPLY], chatScope: "assigned" as const, numberIds: [], teamId: null, maskPhone: false, allowExport: false };
    expect(() => assertCallActor({ ...actor, customRole })).toThrow("answering");
    expect(() => assertCallActor({ ...actor, customRole: { ...customRole, permissions: [...customRole.permissions, Permissions.WHATSAPP_CALL_ANSWER] } })).not.toThrow();
  });
  it("never permits a support or partner session to ring/control", () => {
    expect(() => assertCallActor({ ...actor, actorUserId: "operator" })).toThrow("Support");
    expect(() => assertCallActor({ ...actor, impersonating: true })).toThrow("Support");
    expect(() => assertCallActor({ ...actor, userRole: UserRole.WHITE_LABEL_ADMIN })).toThrow("answering");
  });
  it("accepts only bounded audio offers and known event contracts", () => {
    expect(validSdp(offer)).toBe(true);
    expect(validSdp(offer + "m=video 9 UDP/TLS/RTP/SAVPF 96\r\n")).toBe(false);
    expect(validSdp(offer + "a=" + "x".repeat(65536))).toBe(false);
    expect(parseCallEvent({ id: "c", event: "connect", timestamp: "1795161600", session: { sdp_type: "offer", sdp: offer } })).not.toBeNull();
    expect(parseCallEvent({ id: "c", event: "connect", timestamp: 1795161600, session: { sdp_type: "offer", sdp: offer } })).toBeNull();
    expect(parseCallEvent({ id: "c", event: "connect", timestamp: "1795161600", direction: "BUSINESS_INITIATED", session: { sdp_type: "offer", sdp: offer } })).toBeNull();
    expect(parseCallEvent({ id: "c", event: "terminate", timestamp: "1795161600" })).not.toBeNull();
  });
});
