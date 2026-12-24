// Phone numbers from online stores (ADR-132). Shoppers usually type the number
// the way they say it, "98123 45678", and the store sends the country beside it.

/** Country → calling code and how many digits follow it. */
const COUNTRIES: Record<string, [string, number, number]> = {
  IN: ["91", 10, 10], US: ["1", 10, 10], CA: ["1", 10, 10], GB: ["44", 10, 10], AE: ["971", 8, 9], SA: ["966", 9, 9],
  QA: ["974", 8, 8], KW: ["965", 8, 8], OM: ["968", 8, 8], BH: ["973", 8, 8], SG: ["65", 8, 8], MY: ["60", 8, 10],
  ID: ["62", 8, 12], TH: ["66", 9, 9], PH: ["63", 10, 10], VN: ["84", 9, 9], HK: ["852", 8, 8], AU: ["61", 9, 9], NZ: ["64", 8, 10],
  BD: ["880", 10, 10], PK: ["92", 10, 10], NP: ["977", 10, 10], LK: ["94", 9, 9], ZA: ["27", 9, 9], NG: ["234", 10, 10],
  KE: ["254", 9, 9], GH: ["233", 9, 9], EG: ["20", 10, 10], TR: ["90", 10, 10], IL: ["972", 8, 9], BR: ["55", 10, 11], MX: ["52", 10, 10],
  DE: ["49", 7, 11], FR: ["33", 9, 9], ES: ["34", 9, 9], NL: ["31", 9, 9], BE: ["32", 8, 9], CH: ["41", 9, 9], AT: ["43", 7, 12],
  SE: ["46", 7, 9], IE: ["353", 7, 9], PT: ["351", 9, 9],
};

/** The number in +country form, or null when it cannot be one. */
export function storePhone(raw: string | null | undefined, country?: string | null): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw.replace(/[^\d+]/g, "");
  const international = /^(\+|00)/.test(cleaned);
  const digits = cleaned.replace(/\D/g, "").replace(/^0+/, "");
  const rule = typeof country === "string" ? COUNTRIES[country.trim().toUpperCase()] : undefined;
  if (rule && !international) {
    const [code, min, max] = rule;
    if (digits.length >= min && digits.length <= max) return `+${code}${digits}`;
  }
  // A local number with a leading zero says nothing without its country.
  if (!international && cleaned.startsWith("0")) return null;
  return /^[1-9]\d{6,14}$/.test(digits) ? `+${digits}` : null;
}

/** Whether an order is paid in cash at the door. */
export function isCashOnDelivery(...methods: unknown[]): boolean {
  return methods.flat().some((method) => typeof method === "string" && (/^cod$/i.test(method.trim()) || /cash[\s_-]*on[\s_-]*delivery|\(cod\)/i.test(method)));
}
