import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { codeSample, parseCurl, SAMPLE_LANGUAGES } from "./codeSamples";

const BASE = "https://api.example.test/api/public/v1";
const AUTH = '-H "Authorization: Bearer $NEXAFLOW_API_KEY"';
const getCurl = `curl "${BASE}/contacts?limit=20&search=priya" \\\n  ${AUTH}`;
const postCurl = `curl -X POST ${BASE}/contacts \\\n  ${AUTH} \\\n  -H "Content-Type: application/json" \\\n  -d '{"phoneNumber":"+919876543210","name":"Priya","tags":["vip"],"optedIn":true,"note":null}'`;

describe("parseCurl", () => {
  it("reads a GET with a quoted URL", () => {
    expect(parseCurl(getCurl)).toEqual({
      method: "GET",
      url: `${BASE}/contacts?limit=20&search=priya`,
      headers: [["Authorization", "Bearer $NEXAFLOW_API_KEY"]],
      body: null,
    });
  });

  it("reads method, headers and a JSON body", () => {
    const parsed = parseCurl(postCurl);
    expect(parsed.method).toBe("POST");
    expect(parsed.headers).toContainEqual(["Content-Type", "application/json"]);
    expect(JSON.parse(parsed.body!)).toMatchObject({ name: "Priya", optedIn: true, note: null });
  });

  it("refuses anything that is not curl", () => {
    expect(() => parseCurl("wget https://x")).toThrow();
  });
});

describe("codeSample", () => {
  it("keeps cURL exactly as written", () => {
    expect(codeSample("cURL", postCurl)).toBe(postCurl);
  });

  it("reads the key from the environment in every language", () => {
    expect(codeSample("Node.js", getCurl)).toContain("`Bearer ${process.env.NEXAFLOW_API_KEY}`");
    expect(codeSample("Python", getCurl)).toContain('"Bearer " + os.environ["NEXAFLOW_API_KEY"]');
    expect(codeSample("PHP", getCurl)).toContain(`'Authorization: Bearer ' . getenv("NEXAFLOW_API_KEY")`);
    for (const language of SAMPLE_LANGUAGES) expect(codeSample(language, getCurl)).not.toMatch(/sk_|nfk_/);
  });

  it("builds a Node.js POST with a JSON body", () => {
    const node = codeSample("Node.js", postCurl);
    expect(node).toContain('method: "POST"');
    expect(node).toContain('"Content-Type": "application/json"');
    expect(node).toContain('"phoneNumber": "+919876543210"');
    expect(node).not.toContain("method: \"GET\"");
  });

  it("turns JSON into Python values and lets requests set the content type", () => {
    const py = codeSample("Python", postCurl);
    expect(py).toContain("requests.post(");
    expect(py).toContain('"optedIn": True');
    expect(py).toContain('"note": None');
    expect(py).not.toContain("Content-Type");
  });

  it("sends the body unchanged from PHP", () => {
    const php = codeSample("PHP", postCurl);
    expect(php).toContain("CURLOPT_CUSTOMREQUEST => 'POST'");
    expect(php).toContain(`CURLOPT_POSTFIELDS => '{"phoneNumber":"+919876543210"`);
    expect(php.startsWith("<?php")).toBe(true);
  });

  it("handles every example in the API reference", () => {
    const page = readFileSync(join(__dirname, "../../app/api-docs/page.tsx"), "utf8");
    const examples = [...page.matchAll(/curl: `([^`]*)`/g)].map((m) => m[1].replace(/\$\{BASE\}/g, BASE).replace(/\\\\\n/g, "\\\n").replace(/\\n/g, "\n").replace(/\\\\/g, "\\"));
    expect(examples.length).toBeGreaterThan(10);
    for (const curl of examples) {
      const parsed = parseCurl(curl);
      expect(parsed.url.startsWith(BASE)).toBe(true);
      if (parsed.body !== null) expect(() => JSON.parse(parsed.body!)).not.toThrow();
      for (const language of SAMPLE_LANGUAGES) expect(codeSample(language, curl).length).toBeGreaterThan(20);
    }
  });
});
