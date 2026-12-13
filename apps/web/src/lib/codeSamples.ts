// Turns one cURL example from the API reference into the same request in
// Node.js, Python and PHP, so every endpoint shows four ready-to-run samples
// from a single source. The API key always comes from the NEXAFLOW_API_KEY
// environment variable, never from the sample itself.

export const SAMPLE_LANGUAGES = ["cURL", "Node.js", "Python", "PHP"] as const;
export type SampleLanguage = (typeof SAMPLE_LANGUAGES)[number];

export interface ParsedRequest {
  method: string;
  url: string;
  headers: Array<[string, string]>;
  body: string | null;
}

const KEY_VAR = "$NEXAFLOW_API_KEY";

/** Splits a shell command into words, honouring quotes and `\` line breaks. */
function shellWords(command: string): string[] {
  const words: string[] = [];
  let word = "";
  let quote: "'" | '"' | null = null;
  let inWord = false;
  const text = command.replace(/\\\n/g, " ");
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quote) {
      if (ch === quote) quote = null;
      else if (quote === '"' && ch === "\\" && i + 1 < text.length) word += text[++i];
      else word += ch;
    } else if (ch === "'" || ch === '"') {
      quote = ch;
      inWord = true;
    } else if (/\s/.test(ch)) {
      if (inWord) words.push(word);
      word = "";
      inWord = false;
    } else {
      word += ch;
      inWord = true;
    }
  }
  if (inWord) words.push(word);
  return words;
}

export function parseCurl(command: string): ParsedRequest {
  const words = shellWords(command.trim());
  if (words[0] !== "curl") throw new Error("Not a curl command.");
  let method = "";
  let url = "";
  const headers: Array<[string, string]> = [];
  let body: string | null = null;
  for (let i = 1; i < words.length; i += 1) {
    const w = words[i];
    if (w === "-X" || w === "--request") method = words[++i] ?? "";
    else if (w === "-H" || w === "--header") {
      const raw = words[++i] ?? "";
      const at = raw.indexOf(":");
      if (at > 0) headers.push([raw.slice(0, at).trim(), raw.slice(at + 1).trim()]);
    } else if (w === "-d" || w === "--data" || w === "--data-raw") body = words[++i] ?? "";
    else if (!w.startsWith("-") && !url) url = w;
  }
  if (!url) throw new Error("The curl command has no URL.");
  return { method: (method || (body === null ? "GET" : "POST")).toUpperCase(), url, headers, body };
}

function parsedBody(body: string | null): unknown {
  if (body === null) return undefined;
  try {
    return JSON.parse(body);
  } catch {
    return body;
  }
}

const indent = (text: string, by: string) => text.split("\n").map((line, i) => (i === 0 ? line : by + line)).join("\n");

/** A Python literal for a JSON value (True/False/None, dicts, lists). */
function toPython(value: unknown, level = 0): string {
  const pad = "    ".repeat(level + 1);
  const end = "    ".repeat(level);
  if (value === null) return "None";
  if (value === true) return "True";
  if (value === false) return "False";
  if (typeof value === "number") return String(value);
  if (typeof value === "string") return JSON.stringify(value);
  if (Array.isArray(value)) return value.length ? `[${value.map((v) => toPython(v, level)).join(", ")}]` : "[]";
  const entries = Object.entries(value as Record<string, unknown>);
  if (!entries.length) return "{}";
  return `{\n${entries.map(([k, v]) => `${pad}${JSON.stringify(k)}: ${toPython(v, level + 1)},`).join("\n")}\n${end}}`;
}

function headerValue(lang: "node" | "python" | "php", value: string): string {
  const at = value.indexOf(KEY_VAR);
  if (at < 0) return lang === "php" ? `'${value.replace(/[\\']/g, "\\$&")}'` : JSON.stringify(value);
  const before = value.slice(0, at);
  const after = value.slice(at + KEY_VAR.length);
  if (lang === "node") return `\`${before}\${process.env.NEXAFLOW_API_KEY}${after}\``;
  if (lang === "python") return [JSON.stringify(before), 'os.environ["NEXAFLOW_API_KEY"]', after ? JSON.stringify(after) : ""].filter(Boolean).join(" + ");
  return [`'${before}'`, 'getenv("NEXAFLOW_API_KEY")', after ? `'${after}'` : ""].filter(Boolean).join(" . ");
}

function nodeSample({ method, url, headers, body }: ParsedRequest): string {
  const value = parsedBody(body);
  const lines = [`const response = await fetch(${JSON.stringify(url)}, {`];
  if (method !== "GET") lines.push(`  method: ${JSON.stringify(method)},`);
  lines.push("  headers: {");
  for (const [name, v] of headers) lines.push(`    ${/^[A-Za-z_$][\w$]*$/.test(name) ? name : JSON.stringify(name)}: ${headerValue("node", v)},`);
  lines.push("  },");
  if (value !== undefined) {
    lines.push(typeof value === "string"
      ? `  body: ${JSON.stringify(value)},`
      : `  body: JSON.stringify(${indent(JSON.stringify(value, null, 2), "  ")}),`);
  }
  lines.push("});", "console.log(response.status, await response.json());");
  return lines.join("\n");
}

function pythonSample({ method, url, headers, body }: ParsedRequest): string {
  const value = parsedBody(body);
  const isJson = value !== undefined && typeof value !== "string";
  // requests sets Content-Type itself when given json=.
  const sent = headers.filter(([name]) => !(isJson && name.toLowerCase() === "content-type"));
  const lines = ["import os", "import requests", "", `response = requests.${method.toLowerCase()}(`, `    ${JSON.stringify(url)},`];
  lines.push(`    headers={${sent.map(([name, v]) => `${JSON.stringify(name)}: ${headerValue("python", v)}`).join(", ")}},`);
  if (isJson) lines.push(`    json=${toPython(value, 1)},`);
  else if (typeof value === "string") lines.push(`    data=${JSON.stringify(value)},`);
  lines.push("    timeout=10,", ")", "print(response.status_code, response.json())");
  return lines.join("\n");
}

function phpSample({ method, url, headers, body }: ParsedRequest): string {
  const lines = ["<?php", `$ch = curl_init('${url.replace(/[\\']/g, "\\$&")}');`, "curl_setopt_array($ch, ["];
  if (method !== "GET") lines.push(`    CURLOPT_CUSTOMREQUEST => '${method}',`);
  lines.push("    CURLOPT_HTTPHEADER => [");
  for (const [name, v] of headers) lines.push(`        ${headerValue("php", `${name}: ${v}`)},`);
  lines.push("    ],");
  if (body !== null) lines.push(`    CURLOPT_POSTFIELDS => '${body.replace(/[\\']/g, "\\$&")}',`);
  lines.push("    CURLOPT_RETURNTRANSFER => true,", "]);", "$response = curl_exec($ch);",
    'echo curl_getinfo($ch, CURLINFO_HTTP_CODE), " ", $response, PHP_EOL;', "curl_close($ch);");
  return lines.join("\n");
}

/** The sample for one language; cURL is returned exactly as written. */
export function codeSample(language: SampleLanguage, curl: string): string {
  if (language === "cURL") return curl;
  const request = parseCurl(curl);
  if (language === "Node.js") return nodeSample(request);
  if (language === "Python") return pythonSample(request);
  return phpSample(request);
}
