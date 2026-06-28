// =====================================================================
// Commerce core — pure helpers for the WhatsApp catalog: money formatting,
// product validation, SKU normalization. Dependency-free + unit-tested. Prices
// are integer minor units (e.g. paise/cents), matching the Invoice convention.
// =====================================================================

const CURRENCY_SYMBOLS: Record<string, string> = {
  INR: "₹",
  USD: "$",
  EUR: "€",
  GBP: "£",
  AED: "د.إ",
};

/** Format minor units → a display string, e.g. (129900, "INR") → "₹1,299.00". */
export function formatMoney(minor: number, currency: string): string {
  const symbol = CURRENCY_SYMBOLS[currency] ?? `${currency} `;
  const major = (Math.round(minor) / 100).toFixed(2);
  // Thousands separators on the integer part only.
  const [int, frac] = major.split(".");
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${symbol}${grouped}.${frac}`;
}

/** Normalize a retailer id / SKU: trim, collapse inner whitespace, uppercase. */
export function normalizeRetailerId(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw.trim().replace(/\s+/g, "-").toUpperCase();
}

export interface ProductInput {
  title?: unknown;
  retailerId?: unknown;
  price?: unknown;
  currency?: unknown;
}

/** Validate a product before persisting. Returns a list of human-readable errors. */
export function validateProductInput(input: ProductInput): string[] {
  const errors: string[] = [];
  if (typeof input.title !== "string" || !input.title.trim()) {
    errors.push("Title is required.");
  }
  if (!normalizeRetailerId(input.retailerId)) {
    errors.push("A retailer id (SKU) is required.");
  }
  if (
    typeof input.price !== "number" ||
    !Number.isInteger(input.price) ||
    input.price < 0
  ) {
    errors.push("Price must be a non-negative whole number of minor units.");
  }
  if (input.currency !== undefined && typeof input.currency === "string") {
    if (!/^[A-Z]{3}$/.test(input.currency)) errors.push("Currency must be a 3-letter code.");
  }
  return errors;
}

const AVAILABILITY_LABELS: Record<string, string> = {
  IN_STOCK: "In stock",
  OUT_OF_STOCK: "Out of stock",
  PREORDER: "Pre-order",
};

export function availabilityLabel(value: string): string {
  return AVAILABILITY_LABELS[value] ?? value;
}

/** True for a Prisma unique-constraint violation (P2002) — e.g. a duplicate SKU. */
export function isUniqueViolation(err: unknown): boolean {
  return Boolean(err) && typeof err === "object" && (err as { code?: unknown }).code === "P2002";
}
