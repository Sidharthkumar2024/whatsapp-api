import test from "node:test";
import assert from "node:assert/strict";
import { createNexadly } from "./nexadly.mjs";
const key = "test-fixture";
test("all 19 methods preview offline and keep credentials out", async t => {
  const fetch = t.mock.method(globalThis, "fetch", () => { throw Error("Unexpected network"); });
  const sdk = createNexadly({apiKey:key});
  assert.equal(Object.keys(sdk).length, 19);
  const ids = new Set(["contact","lead","updateContact","updateLead","messages","templateProof"]);
  const paths = new Set();
  for (const [name, fn] of Object.entries(sdk)) {
    const req = await fn(...(ids.has(name) ? ["a1",{}] : [{}]).map(v=>typeof v==="string"?v:{sample:true}));
    assert.equal(req.preview,true);
    assert.ok(!JSON.stringify(req).includes(key));
    const url = new URL(req.url);
    assert.equal(url.origin,"https://api.nexadly.com");
    paths.add(req.method+" "+url.pathname);
  }
  assert.equal(paths.size,19);
  assert.ok(paths.has("GET /api/public/v1/templates/a1/exact"));
  assert.ok(paths.has("POST /api/public/v1/messages/template-exact"));
  assert.ok(paths.has("PATCH /api/public/v1/leads/a1"));
  assert.equal(fetch.mock.callCount(),0);
});
test("scope, encoding, zero and false survive the request builder", async () => {
  const sdk=createNexadly();
  assert.match((await sdk.conversations({active:false})).url,/active=false$/);
  assert.match((await sdk.conversations({active:0})).url,/active=0$/);
  assert.match((await sdk.contacts({search:"A&B"})).url,/A%26B$/);
  await assert.rejects(sdk.messages("../anything"));
  await assert.rejects(sdk.conversations({active:"yes"}));
  assert.throws(()=>createNexadly({preview:false}));
});
test("live mode is read-only by default and does not follow redirects",async t=>{
  const f=t.mock.method(globalThis,"fetch",async (url,init)=>{
    assert.equal(init.redirect,"error");assert.equal(init.headers.Authorization,"Bearer "+key);
    return Response.json({success:true,data:[],pagination:{total:0}});
  });
  const sdk=createNexadly({apiKey:key,preview:false});
  await assert.rejects(sdk.sendText({text:"example"}),{code:"WRITES_DISABLED"});
  assert.equal((await sdk.contacts()).pagination.total,0);
  assert.equal(f.mock.callCount(),1);
});
test("writes are never replayed, even on timeout or HTTP 429",async t=>{
  const sdk=createNexadly({apiKey:key,preview:false,allowWrites:true});
  const f=t.mock.method(globalThis,"fetch",async ()=>Response.json({success:false,error:{code:"LIMIT"}},{status:429,headers:{"retry-after":"30"}}));
  await assert.rejects(sdk.flowWebhook({eventId:"sample"}),{code:"LIMIT",status:429,retryAfter:"30"});
  f.mock.mockImplementation(async()=>{throw Error(key)});
  await assert.rejects(sdk.sendTemplate({templateName:"demo"}),{code:"TRANSPORT_ERROR",message:"Nexadly API TRANSPORT_ERROR"});
  assert.equal(f.mock.callCount(),2);
});
