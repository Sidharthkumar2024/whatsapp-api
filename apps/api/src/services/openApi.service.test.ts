import { describe, expect, it } from "vitest";
import { buildPublicOpenApiSpec } from "./openApi.service";

describe("buildPublicOpenApiSpec", () => {
  it("documents the strict Chair Manage proof and immutable attempt outcomes", () => {
    const spec = buildPublicOpenApiSpec({ serverUrl: "https://api.example.test" });
    expect(spec.paths["/api/public/v1/templates/{templateId}/exact"].get.parameters.every(parameter => parameter.required)).toBe(true);
    expect(spec.paths["/api/public/v1/messages/template-exact"].post.responses["202"].content["application/json"].schema.properties.data.$ref).toBe("#/components/schemas/ExactTemplateAttempt");
    expect(spec.components.schemas.ExactTemplateSend.additionalProperties).toBe(false);
    expect(spec.components.schemas.ExactTemplateSend.required).toContain("clientEventId");
    expect(spec.components.schemas.ExactTemplateAttempt.properties.delivered.enum).toEqual([false]);
    expect(spec.components.schemas.ExactTemplateAttempt.properties.status.enum).toEqual(["ACCEPTED", "SENDING", "UNCERTAIN", "CANCELLED"]);
  });
  it("builds an OpenAPI 3 spec for the public API surface", () => {
    const spec = buildPublicOpenApiSpec({ serverUrl: "https://api.example.com/" });

    expect(spec.openapi).toBe("3.0.3");
    expect(spec.servers[0].url).toBe("https://api.example.com");
    expect(spec.paths["/api/public/v1/status"].get.summary).toMatch(/validate/i);
    expect(spec.paths["/api/public/v1/contacts"].post.requestBody.required).toBe(
      true,
    );
    expect(spec.paths["/api/public/v1/leads/{id}"].patch.summary).toBe(
      "Update lead",
    );
    expect(spec.components.securitySchemes.bearerApiKey.type).toBe("http");
    expect(spec.components.securitySchemes.headerApiKey.name).toBe(
      "X-NexaFlow-API-Key",
    );
  });

  it("describes a new webhook receipt and the original run on replay", () => {
    const spec = buildPublicOpenApiSpec({ serverUrl: "https://api.example.com" });
    const webhook = spec.paths["/api/public/v1/flows/webhook"].post;
    const fresh = webhook.responses["202"].content["application/json"];
    const replay = webhook.responses["200"].content["application/json"];

    expect(fresh.schema.properties.data.$ref).toBe("#/components/schemas/IncomingWebhookReceipt");
    expect(replay.schema).toEqual(fresh.schema);
    expect(fresh.example).toMatchObject({ success: true, data: { duplicate: false } });
    expect(replay.example).toEqual({ success: true, data: { runId: fresh.example.data.runId, duplicate: true } });
    expect(fresh.example.data.runId).toMatch(new RegExp(spec.components.schemas.IncomingWebhookReceipt.properties.runId.pattern));
    expect(webhook.responses["409"].content["application/json"].schema.$ref).toBe("#/components/schemas/ApiError");
  });

  it("documents sends, number choice, error codes and rate-limit headers (ADR-088)", () => {
    const spec = buildPublicOpenApiSpec({ serverUrl: "https://api.example.com" }) as any;
    const text = spec.paths["/api/public/v1/messages/text"].post;
    expect(text.requestBody.content["application/json"].schema.required).toEqual(["phoneNumber", "text"]);
    expect(text.responses["409"].description).toMatch(/WINDOW_CLOSED/);
    expect(text.responses["403"].description).toMatch(/OPTED_OUT/);
    expect(text.responses["403"].description).toMatch(/NUMBER_NOT_ALLOWED/);
    expect(text.responses["429"].$ref).toBe("#/components/responses/RateLimited");
    expect(spec.paths["/api/public/v1/messages/template"].post.requestBody.content["application/json"].schema.properties.wabaNumberId).toBeDefined();
    expect(spec.paths["/api/public/v1/numbers"].get).toBeDefined();
    expect(spec.components.responses.RateLimited.headers["RateLimit-Policy"]).toBeDefined();
    expect(spec.components.schemas.ErrorCode.enum).toEqual(expect.arrayContaining(["WINDOW_CLOSED", "OPTED_OUT", "NUMBER_NOT_ALLOWED", "TOO_MANY_REQUESTS"]));
    expect(spec["x-error-codes"].find((e: { code: string }) => e.code === "WINDOW_CLOSED").status).toBe(409);
    expect(spec.paths["/api/public/v1/flows/webhook"].post.responses["429"].$ref).toBe("#/components/responses/RateLimited");
  });
});
