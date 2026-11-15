import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { parse, type DefaultTreeAdapterMap } from "parse5";
import { requestPublicUrl } from "./flow/flowHttp";

type Node = DefaultTreeAdapterMap["node"];
const ignored = new Set(["head", "script", "style", "template", "noscript", "nav", "footer", "svg"]);
const block = new Set(["article", "div", "main", "section", "p", "li", "br", "tr", "h1", "h2", "h3", "h4", "h5", "h6"]);

export async function previewKnowledgeWebSource(sourceUrl: string, website: boolean) {
  const start = new URL(sourceUrl);
  start.hash = "";
  const pending = [start.href];
  const seen = new Set(pending);
  const pages: string[] = [];
  const sections: string[] = [];
  const signal = AbortSignal.timeout(12000);
  for (let index = 0; index < pending.length; index++) {
    const url = pending[index];
    try {
      const result = await requestPublicUrl(url, {
        method: "GET", headers: { accept: "text/html,text/plain" }, signal,
        httpsOnly: true, maxResponseBytes: 512_000,
      });
      if (result.status !== 200 || !result.body || !/^text\/(html|plain)(?:;|$)/i.test(result.contentType)) continue;
      const words: string[] = [];
      const visit = (node: Node) => {
        const tag = "tagName" in node ? node.tagName : "";
        if (ignored.has(tag)) return;
        if (node.nodeName === "#text" && "value" in node) words.push(node.value);
        if (tag === "a" && website && pending.length < 6 && "attrs" in node) {
          const href = node.attrs.find(attr => attr.name === "href")?.value;
          if (href) {
            try {
              const link = new URL(href, url);
              link.hash = "";
              if (link.origin === start.origin && !link.username && !link.password && !seen.has(link.href)) {
                seen.add(link.href);
                pending.push(link.href);
              }
            } catch { /* Ignore malformed links. */ }
          }
        }
        if ("childNodes" in node) node.childNodes.forEach(visit);
        if (block.has(tag)) words.push("\n");
      };
      if (result.contentType.startsWith("text/plain")) words.push(result.body);
      else visit(parse(result.body));
      const content = words.join("").split("\n").map(line => line.replace(/\s+/g, " ").trim()).filter(Boolean).join("\n");
      if (content) {
        pages.push(url);
        sections.push(website ? `${url}\n${content.slice(0, 8000)}` : content.slice(0, 50000));
      }
    } catch {
      if (index === 0 || signal.aborted) break;
    }
  }
  if (!pages.length) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Could not read text from this public HTTPS page.");
  return { content: sections.join("\n\n").slice(0, 50000), pages };
}

export const knowledgeResyncDays = { daily: 1, weekly: 7, monthly: 30 } as const;
export type KnowledgeResyncInterval = keyof typeof knowledgeResyncDays;

export function nextKnowledgeResync(interval: string | null, now = Date.now()): Date | null {
  if (!interval || !Object.prototype.hasOwnProperty.call(knowledgeResyncDays, interval)) return null;
  return new Date(now + knowledgeResyncDays[interval as KnowledgeResyncInterval] * 86_400_000);
}
