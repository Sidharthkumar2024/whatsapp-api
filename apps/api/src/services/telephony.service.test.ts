import { CallStatus } from "@nexaflow/db";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  mapTwilioCallStatus,
  telephonyWebhookToken,
  verifyTelephonyWebhookToken,
} from "./telephony.service";

const originalSecret = process.env.TELEPHONY_WEBHOOK_SIGNING_SECRET;

describe("telephony provider controls", () => {
  beforeEach(() => {
    process.env.TELEPHONY_WEBHOOK_SIGNING_SECRET = "test-telephony-signing-secret";
  });
  afterEach(() => {
    if (originalSecret === undefined) delete process.env.TELEPHONY_WEBHOOK_SIGNING_SECRET;
    else process.env.TELEPHONY_WEBHOOK_SIGNING_SECRET = originalSecret;
  });

  it("maps Twilio lifecycle states without claiming unknown states succeeded", () => {
    expect(mapTwilioCallStatus("queued")).toBe(CallStatus.QUEUED);
    expect(mapTwilioCallStatus("in-progress")).toBe(CallStatus.IN_PROGRESS);
    expect(mapTwilioCallStatus("completed")).toBe(CallStatus.COMPLETED);
    expect(mapTwilioCallStatus("no-answer")).toBe(CallStatus.NO_ANSWER);
    expect(mapTwilioCallStatus("unexpected")).toBe(CallStatus.FAILED);
  });

  it("binds webhook tokens to both callback kind and resource id", () => {
    const token = telephonyWebhookToken("status", "call-1");
    expect(verifyTelephonyWebhookToken("status", "call-1", token)).toBe(true);
    expect(verifyTelephonyWebhookToken("status", "call-2", token)).toBe(false);
    expect(verifyTelephonyWebhookToken("inbound", "call-1", token)).toBe(false);
  });
});
