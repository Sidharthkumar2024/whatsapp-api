import { describe, expect, it } from "vitest";
import { buildPublicOpenApiSpec } from "./openApi.service";

describe("buildPublicOpenApiSpec", () => {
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
});
