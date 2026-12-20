import { createNexadly } from "./nexadly.mjs";
const api = createNexadly();
for (const request of [
  api.status(),
  api.conversations({active:false, page:1, limit:10}),
  api.contacts({tag:"Demo"}),
  api.sendText({phoneNumber:"+12025550145", text:"A sample reply"}),
  api.flowWebhook({triggerName:"booking",contactId:"cm00000000000000000000001",eventId:"sample-01"}),
]) console.log(await request);
