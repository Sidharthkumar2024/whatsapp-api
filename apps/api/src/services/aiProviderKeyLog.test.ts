import { describe, expect, it } from "vitest";
import { AiProviderKey } from "@nexaflow/db";
import { buildProviderRequest, parseProviderResponse, parseUsage } from "./aiGateway.service";
import { scrubDetail } from "./aiProviderKeyLog.service";

describe("new providers (ADR-078)", () => {
  it.each([
    [AiProviderKey.GROQ, "https://api.groq.com/openai/v1/chat/completions", "llama-3.1-8b-instant"],
    [AiProviderKey.MISTRAL, "https://api.mistral.ai/v1/chat/completions", "mistral-small-latest"],
    [AiProviderKey.OPENROUTER, "https://openrouter.ai/api/v1/chat/completions", "openai/gpt-4o-mini"],
  ])("%s uses the OpenAI format", (provider, url, model) => {
    const req = buildProviderRequest({ provider, apiKey: "k-123", prompt: "hi" });
    expect(req.url).toBe(url);
    expect(req.model).toBe(model);
    expect(req.headers.Authorization).toBe("Bearer k-123");
  });

  it("Azure OpenAI puts the deployment in the path and the key in api-key", () => {
    const req = buildProviderRequest({ provider: AiProviderKey.AZURE_OPENAI, apiKey: "az-key", baseUrl: "https://acme.openai.azure.com/", model: "gpt4o-prod", prompt: "hi", system: "Be brief" });
    expect(req.url).toBe("https://acme.openai.azure.com/openai/deployments/gpt4o-prod/chat/completions?api-version=2024-06-01");
    expect(req.headers).toEqual({ "api-key": "az-key", "content-type": "application/json" });
    expect(req.body).toEqual({ max_tokens: 64, messages: [{ role: "system", content: "Be brief" }, { role: "user", content: "hi" }] });
    expect(() => buildProviderRequest({ provider: AiProviderKey.AZURE_OPENAI, apiKey: "k", model: "x", prompt: "hi" })).toThrow(/base URL/);
    expect(() => buildProviderRequest({ provider: AiProviderKey.AZURE_OPENAI, apiKey: "k", baseUrl: "https://a.example", prompt: "hi" })).toThrow(/model/);
  });

  it("Azure responses read like OpenAI's", () => {
    const json = { choices: [{ message: { content: " ok " } }], usage: { prompt_tokens: 3, completion_tokens: 1 } };
    expect(parseProviderResponse(AiProviderKey.AZURE_OPENAI, json)).toBe("ok");
    expect(parseUsage(AiProviderKey.AZURE_OPENAI, json)).toEqual({ inputTokens: 3, outputTokens: 1 });
  });

  it("sends system instructions and history in each provider's format", () => {
    const messages = [{ role: "user" as const, content: "Hi" }, { role: "assistant" as const, content: "Hello" }, { role: "user" as const, content: "Open?" }];
    const anthropic = buildProviderRequest({ provider: AiProviderKey.ANTHROPIC, apiKey: "k", prompt: "", system: "Sys", messages, model: "claude-sonnet-4-6", temperature: 0.2 });
    expect(anthropic.body).toMatchObject({ system: "Sys", temperature: 0.2, messages });
    const gemini = buildProviderRequest({ provider: AiProviderKey.GEMINI, apiKey: "k", prompt: "", system: "Sys", messages });
    expect(gemini.body).toMatchObject({
      systemInstruction: { parts: [{ text: "Sys" }] },
      contents: [{ role: "user", parts: [{ text: "Hi" }] }, { role: "model", parts: [{ text: "Hello" }] }, { role: "user", parts: [{ text: "Open?" }] }],
    });
    const openai = buildProviderRequest({ provider: AiProviderKey.OPENAI, apiKey: "k", prompt: "", system: "Sys", messages });
    expect((openai.body.messages as unknown[])[0]).toEqual({ role: "system", content: "Sys" });
    expect(openai.body.messages).toHaveLength(4);
  });

  it("keeps the old single-prompt shape unchanged", () => {
    const req = buildProviderRequest({ provider: AiProviderKey.ANTHROPIC, apiKey: "k", prompt: "Reply OK", maxTokens: 16 });
    expect(req.body).toEqual({ model: "claude-sonnet-5-6", max_tokens: 4016, output_config: { effort: "low" }, messages: [{ role: "user", content: "Reply OK" }] });
  });
});

describe("scrubDetail", () => {
  it("removes the key and key-shaped strings", () => {
    const key = "sk-proj-abcdefghijklmnopqrstuvwxyz123456";
    expect(scrubDetail(`Incorrect API key provided: ${key}`, key)).toBe("Incorrect API key provided: [key]");
    expect(scrubDetail("Bad key gsk_x and gsk-ABCDEFGHIJKL")).toBe("Bad key gsk_x and [key]");
    expect(scrubDetail("url ?key=AIzaSyA1234567890abcdefghijk&x=1")).toBe("url ?key=[key]&x=1");
    expect(scrubDetail("status 401")).toBe("status 401");
    expect(scrubDetail(null)).toBeNull();
    expect(scrubDetail("x".repeat(400))?.length).toBeLessThanOrEqual(300);
  });
});
