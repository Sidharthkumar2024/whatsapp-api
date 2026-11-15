import type { SendTemplateArgs } from "../types";

/** Meta-format template components: body values, then any extra parts
 *  (header media, limited-time offer, copy-code button). */
export function templateComponents(args: Pick<SendTemplateArgs, "bodyParams" | "extraComponents">): { components?: Array<Record<string, unknown>> } {
  const components: Array<Record<string, unknown>> = [];
  if (args.bodyParams && args.bodyParams.length > 0) {
    components.push({ type: "body", parameters: args.bodyParams.map((text) => ({ type: "text", text })) });
  }
  if (args.extraComponents?.length) components.push(...args.extraComponents);
  return components.length ? { components } : {};
}
