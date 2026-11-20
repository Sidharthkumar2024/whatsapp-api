import { describe, expect, it } from "vitest";
import { SENTRY_REQUEST_DATA_POLICY, scrubObservabilityEvent } from "./observabilityPrivacy";
describe("telemetry request privacy", () => {
  it("explicitly disables SDK request body, auth, cookie and query capture", () => {
    expect(SENTRY_REQUEST_DATA_POLICY.include).toMatchObject({data:false,cookies:false,headers:false,ip:false,query_string:false,user:false});
  });
  it("removes call request data and nested SDP/claim credentials before export", () => {
    const sdp="v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n";
    const original={request:{url:"https://api.example.test/api/v1/whatsapp-calls/c/pre-accept?token=private",data:{claimToken:"private-claim",answer:sdp},headers:{Authorization:"Bearer private"},cookies:{session:"private"}},extra:{offer:sdp,claimToken:"private-claim",context:{sdp}},exception:{values:[{value:sdp}]}};
    const safe=scrubObservabilityEvent(original);
    expect(safe.request.data).toBeUndefined(); expect(safe.request.headers).toBeUndefined(); expect(safe.request.cookies).toBeUndefined();
    expect(safe.request.url).toBe("https://api.example.test/api/v1/whatsapp-calls/c/pre-accept");
    expect(JSON.stringify(safe)).not.toMatch(/private|v=0|m=audio/);
    expect(original.request.data.answer).toBe(sdp);
  });
  it("also protects merchant secrets in custom extras, bodies and HTTP breadcrumbs", () => {
    const event={extra:{key_secret:"merchant-secret",webhookSecret:"hook-secret",client_secret:"client-secret",rawBody:'{"keySecret":"merchant-secret"}'},breadcrumbs:[{data:{url:"https://u:p@provider.example.test/path?api_key=secret",body:{keySecret:"secret"}}}],tags:{route:"/api/v1/partner-merchant/config",status:"502"}};
    const safe=scrubObservabilityEvent(event); expect(JSON.stringify(safe)).not.toMatch(/merchant-secret|hook-secret|client-secret|u:p|api_key=/);expect(safe.tags).toEqual(event.tags);
  });
  it("redacts voice preview audio and text in structured and serialized extras", () => {
    const safe = scrubObservabilityEvent({
      extra: {
        audio_base64: "private-audio",
        turn: { transcript: "private-transcript", reply: "private-reply" },
        providerExcerpt: '{"audioBase64":"private-response"}',
      },
      tags: { route: "voice-preview" },
    });
    expect(JSON.stringify(safe)).not.toContain("private-");
    expect(safe.tags.route).toBe("voice-preview");
  });
  it("does not accidentally export cyclic or deep payloads", () => { const value:any={};value.next=value;expect(()=>JSON.stringify(scrubObservabilityEvent(value))).not.toThrow(); });
});
