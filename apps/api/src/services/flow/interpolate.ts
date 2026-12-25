/** Replace `{{var.path}}` placeholders with values from the run variables. Missing values become "". */
export function interpolate(template: string, vars: Record<string, unknown>): string {
  return fill(template, vars, (value) => value === null || value === undefined ? "" : String(value));
}

/** Values after "?" are encoded, so a name with "&" or a space cannot change the address. */
export function interpolateUrl(template: string, vars: Record<string, unknown>): string {
  const query = template.indexOf("?");
  if (query === -1) return interpolate(template, vars);
  return interpolate(template.slice(0, query), vars) +
    fill(template.slice(query), vars, (value) => value === null || value === undefined ? "" : encodeURIComponent(String(value)));
}

/** Fill a JSON text. Quotes and line breaks inside a customer's answer keep the JSON valid. */
export function interpolateJson(template: string, vars: Record<string, unknown>): string {
  return fill(template, vars, (value) => value === null || value === undefined ? ""
    : typeof value === "object" ? JSON.stringify(value) : JSON.stringify(String(value)).slice(1, -1));
}

function fill(template: string, vars: Record<string, unknown>, print: (value: unknown) => string): string {
  return template.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, path) => {
    const parts = (path as string).split(".");
    let cur: unknown = vars;
    for (const p of parts) {
      if (cur && typeof cur === "object" && p in (cur as Record<string, unknown>)) {
        cur = (cur as Record<string, unknown>)[p];
      } else {
        return print(undefined);
      }
    }
    return print(cur);
  });
}
