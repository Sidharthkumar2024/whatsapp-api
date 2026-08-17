import { describe, expect, it } from "vitest";
import { CampaignType } from "@nexaflow/db";
import {
  buildReviewTemplateParams,
  getReviewTemplateVariableCount,
  isHttpsReviewDestination,
  isReviewCampaign,
  parseReviewRequestAudience,
  rollupReviewStatuses,
} from "./reviewRequest.service";
import { MessageStatus } from "@nexaflow/db";

describe("review request audience", () => {
  it("normalizes and deduplicates E.164 recipients", () => {
    expect(parseReviewRequestAudience(JSON.stringify({
      numbers: ["+91 98765-43210", "+919876543210", "bad"],
      bodyParams: ["Nexa Dental", "https://reviews.example.com/test/review"],
      reviewUrl: "https://reviews.example.com/test/review",
      businessName: "Nexa Dental",
    }))).toMatchObject({ numbers: ["+919876543210"], businessName: "Nexa Dental" });
  });

  it("rejects malformed or incomplete persisted payloads", () => {
    expect(parseReviewRequestAudience("not-json")).toBeNull();
    expect(parseReviewRequestAudience(JSON.stringify({ numbers: ["+919876543210"] }))).toBeNull();
  });
});

describe("review status rollup", () => {
  it("counts delivered/read as accepted and read as delivered", () => {
    expect(rollupReviewStatuses({ SENT: 2, DELIVERED: 3, READ: 4, FAILED: 1 } as Record<MessageStatus, number>))
      .toEqual({ sent: 9, delivered: 7, read: 4, failed: 1 });
  });
});

describe("review campaign detection", () => {
  it("uses the dedicated enum and supports the rollout prefix", () => {
    expect(isReviewCampaign({ type: CampaignType.REVIEW_REQUEST, description: null })).toBe(true);
    expect(isReviewCampaign({ type: CampaignType.BROADCAST, description: "[review-request]{}" })).toBe(true);
    expect(isReviewCampaign({ type: CampaignType.BROADCAST, description: null })).toBe(false);
  });
});

describe("review template contract", () => {
  it("allows any HTTPS review destination and rejects unsafe protocols", () => {
    expect(isHttpsReviewDestination("https://reviews.example.com/nexa")).toBe(true);
    expect(isHttpsReviewDestination("http://reviews.example.com/nexa")).toBe(false);
    expect(isHttpsReviewDestination("javascript:alert(1)")).toBe(false);
    expect(isHttpsReviewDestination("https://localhost/review")).toBe(false);
  });

  it("finds the highest numbered body variable", () => {
    expect(getReviewTemplateVariableCount("Hi {{1}}, review {{2}}. Ref {{4}}"))
      .toBe(4);
  });

  it("returns zero when a template is not personalized", () => {
    expect(getReviewTemplateVariableCount("Please review us")).toBe(0);
  });

  it("pins business name and review URL while preserving approved extra variables", () => {
    expect(buildReviewTemplateParams(
      4,
      "Nexa Dental",
      "https://reviews.example.com/test/review",
      ["spoofed name", "https://evil.example", "Tuesday", "Toronto"],
    )).toEqual([
      "Nexa Dental",
      "https://reviews.example.com/test/review",
      "Tuesday",
      "Toronto",
    ]);
  });

  it("rejects missing extra variables required by an approved template", () => {
    expect(() => buildReviewTemplateParams(
      3,
      "Nexa Dental",
      "https://reviews.example.com/test/review",
    )).toThrow("requires exactly 3 body variables");
  });
});
