// Reading a lead: pure helpers with no database access (ADR-107).
//
// Portals send JSON, form data, XML or a query string, each with their own
// field names. A customer's own path is tried first, then the usual names.

export const LEAD_SOURCE_KINDS = {
  "99ACRES": "99acres",
  MAGICBRICKS: "MagicBricks",
  HOUSING: "Housing.com",
  JUSTDIAL: "JustDial",
  INDIAMART: "IndiaMART",
  SULEKHA: "Sulekha",
  COMMONFLOOR: "CommonFloor",
  FACEBOOK_LEADS: "Facebook Lead Ads",
  WEBSITE_FORM: "Website form",
  OTHER: "Other",
} as const;
export type LeadSourceKind = keyof typeof LEAD_SOURCE_KINDS;

export const LEAD_FIELDS = ["name", "phone", "email", "project", "city", "budget", "message", "externalId"] as const;
export type LeadField = (typeof LEAD_FIELDS)[number];
export type LeadFields = Partial<Record<LeadField, string>>;

const COMMON: Record<LeadField, string[]> = {
  name: ["name", "fullname", "customername", "leadname", "buyername", "contactname", "sendername", "username"],
  phone: ["phone", "mobile", "phonenumber", "mobilenumber", "mobileno", "phoneno", "contactnumber", "contactno", "leadphone", "customerphone", "whatsapp", "whatsappnumber", "sendermobile", "contact"],
  email: ["email", "emailid", "emailaddress", "mail", "leademail", "senderemail"],
  project: ["project", "projectname", "property", "propertyname", "product", "productname", "category", "service", "subject"],
  city: ["city", "cityname", "location", "locality", "area"],
  budget: ["budget", "price", "maxbudget", "budgetrange"],
  message: ["message", "query", "comments", "comment", "requirement", "description", "remarks", "details"],
  externalId: ["leadid", "enquiryid", "inquiryid", "queryid", "referenceid", "id"],
};
const BY_KIND: Partial<Record<LeadSourceKind, Partial<Record<LeadField, string[]>>>> = {
  INDIAMART: {
    name: ["sendername"], phone: ["sendermobile", "sendermobilealt", "senderphone"], email: ["senderemail", "senderemailalt"],
    project: ["queryproductname", "querymcatname", "subject"], city: ["sendercity"], message: ["querymessage", "subject"], externalId: ["uniquequeryid"],
  },
  JUSTDIAL: { phone: ["mobile", "phone"], project: ["category"], city: ["city", "area"], externalId: ["leadid"] },
  FACEBOOK_LEADS: { name: ["fullname", "firstname"], phone: ["phonenumber"], project: ["formname", "campaignname"], externalId: ["leadgenid", "leadid", "id"] },
};

const squash = (key: string) => key.toLowerCase().replace(/[^a-z0-9]/g, "");
const MAX_LEAVES = 300;

/** Every simple value in the payload, keyed by its squashed field name; the first wins. */
export function leafValues(payload: unknown): Map<string, string> {
  const out = new Map<string, string>();
  let seen = 0;
  const walk = (value: unknown, key: string, depth: number) => {
    if (depth > 6 || seen >= MAX_LEAVES || value === null || value === undefined) return;
    if (typeof value === "object") {
      const list = value as Record<string, unknown>;
      // Facebook-style [{ name: "phone_number", values: ["…"] }] rows.
      if (typeof list.name === "string" && Array.isArray(list.values)) { walk(list.values[0], list.name, depth + 1); return; }
      for (const [childKey, child] of Object.entries(list)) walk(child, Array.isArray(value) ? key : childKey, depth + 1);
      return;
    }
    seen += 1;
    const text = String(value).trim();
    const name = squash(key);
    if (text && name && !out.has(name)) out.set(name, text.slice(0, 2000));
  };
  walk(payload, "", 0);
  return out;
}

const PATH = /^[A-Za-z0-9_$ -]+(\.[A-Za-z0-9_$ -]+|\[\d+\])*$/;
export const validLeadPath = (path: string) => path.length <= 120 && PATH.test(path);

function atPath(payload: unknown, path: string): string | null {
  let current: unknown = payload;
  for (const part of path.replace(/\[(\d+)\]/g, ".$1").split(".")) {
    if (current === null || typeof current !== "object" || !Object.prototype.hasOwnProperty.call(current, part)) return null;
    current = (current as Record<string, unknown>)[part];
  }
  return typeof current === "string" || typeof current === "number" ? String(current).trim().slice(0, 2000) || null : null;
}

export function readLeadFields(kind: LeadSourceKind, payload: unknown, paths: Partial<Record<LeadField, string>> = {}): LeadFields {
  const leaves = leafValues(payload);
  const fields: LeadFields = {};
  for (const field of LEAD_FIELDS) {
    const custom = paths[field] ? atPath(payload, paths[field]!) : null;
    const known = [...(BY_KIND[kind]?.[field] ?? []), ...COMMON[field]].map((key) => leaves.get(key)).find(Boolean);
    const value = custom ?? known;
    if (value) fields[field] = value;
  }
  if (!paths.name && leaves.get("firstname") && (!fields.name || fields.name === leaves.get("firstname"))) {
    fields.name = [leaves.get("firstname"), leaves.get("lastname")].filter(Boolean).join(" ");
  }
  return fields;
}

/** International number, or null. Ten-digit numbers starting 6–9 are read as Indian mobiles. */
export function leadPhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const first = raw.split(/[,;/|]/)[0].trim();
  const international = /^(\+|00)/.test(first);
  const digits = first.replace(/\D/g, "").replace(/^0+/, "");
  if (international) return /^[1-9]\d{6,14}$/.test(digits) ? `+${digits}` : null;
  if (/^[6-9]\d{9}$/.test(digits)) return `+91${digits}`;
  if (/^91[6-9]\d{9}$/.test(digits)) return `+${digits}`;
  return /^[1-9]\d{10,14}$/.test(digits) ? `+${digits}` : null;
}

const decodeXml = (text: string) => text
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&").trim();

/** Leaf elements of a simple lead document. Entities and DTDs are never expanded. */
export function parseLeadXml(xml: string): Record<string, string> {
  const out: Record<string, string> = Object.create(null) as Record<string, string>;
  const leaf = /<([A-Za-z_][\w.-]*)(?:\s[^<>]*)?>((?:<!\[CDATA\[[\s\S]*?\]\]>|[^<])*)<\/\1\s*>/g;
  for (const [, tag, text] of xml.matchAll(leaf)) {
    if (Object.keys(out).length >= MAX_LEAVES) break;
    if (!(tag in out) && text.trim()) out[tag] = decodeXml(text);
  }
  return { ...out };
}

/** Meta rejects empty parameters, new lines, tabs and runs of spaces. */
export function templateParam(value: string | undefined, field: string): string {
  const clean = (value ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
  return clean || (field === "name" ? "there" : "-");
}

export function sampleLead(kind: LeadSourceKind, phone: string): unknown {
  const id = `test-${Date.now()}`;
  if (kind === "INDIAMART") return { CODE: 200, STATUS: "SUCCESS", RESPONSE: { UNIQUE_QUERY_ID: id, SENDER_NAME: "Sample Lead", SENDER_MOBILE: phone, SENDER_EMAIL: "lead@example.com", SENDER_CITY: "Pune", QUERY_PRODUCT_NAME: "Sample product", QUERY_MESSAGE: "Please share the price." } };
  if (kind === "JUSTDIAL") return { leadid: id, name: "Sample Lead", mobile: phone, email: "lead@example.com", category: "Interior designers", city: "Pune" };
  if (kind === "FACEBOOK_LEADS") return { id, full_name: "Sample Lead", phone_number: phone, email: "lead@example.com", form_name: "Sample form", city: "Pune" };
  return { lead_id: id, name: "Sample Lead", phone, email: "lead@example.com", project: "Sample project", city: "Pune", budget: "50 lakh", message: "Please call me back." };
}

/** Pure: median and 90th percentile of answered leads, in seconds. */
export function responseTimes(seconds: number[]) {
  const sorted = [...seconds].sort((a, b) => a - b);
  const at = (p: number) => sorted.length ? Math.round(sorted[Math.max(0, Math.ceil(p * sorted.length) - 1)]) : null;
  return { median: at(0.5), p90: at(0.9) };
}
