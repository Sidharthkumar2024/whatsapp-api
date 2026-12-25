// =====================================================================
// Commerce ↔ Meta catalog — pure transforms from Meta Catalog product JSON to
// our CatalogProduct fields. Dependency-free + unit-tested: Meta returns prices
// in several string shapes ("999.00 INR", "$9.99", "₹1,299.00", or numeric +
// separate currency), and getting minor-units/currency parsing wrong corrupts
// every imported price. The live Graph fetch lives in the .service file.
// =====================================================================

const SYMBOL_TO_CURRENCY: Record<string, string> = {
  "₹": "INR",
  $: "USD",
  "€": "EUR",
  "£": "GBP",
};

/**
 * Parse a Meta price into integer minor units + a 3-letter currency.
 * Accepts: numeric (with an explicit `currency`), "1234.50 USD", "$9.99",
 * "₹1,299.00". Falls back to {0, fallbackCurrency} when unparseable.
 */
export function parseMetaPrice(
  raw: unknown,
  currency?: string,
  fallbackCurrency = "INR",
): { price: number; currency: string } {
  const fallback = (currency && /^[A-Za-z]{3}$/.test(currency) ? currency : fallbackCurrency).toUpperCase();

  if (typeof raw === "number" && Number.isFinite(raw)) {
    return { price: Math.max(0, Math.round(raw * 100)), currency: fallback };
  }
  if (typeof raw !== "string") return { price: 0, currency: fallback };

  const s = raw.trim();
  if (!s) return { price: 0, currency: fallback };

  // Trailing 3-letter ISO code, e.g. "1234.50 USD" (requires a space so plain
  // words like "free" don't get split into amount "f" + currency "ree").
  const trailing = s.match(/^(.+?)\s+([A-Za-z]{3})$/);
  let amountPart = s;
  let cur = fallback;
  if (trailing) {
    amountPart = trailing[1];
    cur = trailing[2].toUpperCase();
  } else {
    // Leading currency symbol, e.g. "$9.99" / "₹1,299.00"
    const sym = Object.keys(SYMBOL_TO_CURRENCY).find((x) => s.startsWith(x));
    if (sym) {
      amountPart = s.slice(sym.length);
      cur = SYMBOL_TO_CURRENCY[sym];
    } else if (currency && /^[A-Za-z]{3}$/.test(currency)) {
      cur = currency.toUpperCase();
    }
  }

  const amount = Number.parseFloat(amountPart.replace(/[,\s]/g, ""));
  if (!Number.isFinite(amount)) return { price: 0, currency: cur };
  return { price: Math.max(0, Math.round(amount * 100)), currency: cur };
}

/** Map Meta's availability strings to our enum. */
export function mapMetaAvailability(raw: unknown): "IN_STOCK" | "OUT_OF_STOCK" | "PREORDER" {
  const v = typeof raw === "string" ? raw.toLowerCase().replace(/[\s_-]+/g, " ").trim() : "";
  if (v === "out of stock" || v === "discontinued") return "OUT_OF_STOCK";
  if (v === "preorder" || v === "available for order") return "PREORDER";
  return "IN_STOCK";
}

export interface MetaCatalogProduct {
  id?: string;
  retailer_id?: string;
  name?: string;
  description?: string;
  price?: string | number;
  currency?: string;
  image_url?: string;
  availability?: string;
}

export interface MappedProduct {
  retailerId: string;
  title: string;
  description: string | null;
  price: number;
  currency: string;
  imageUrl: string | null;
  availability: "IN_STOCK" | "OUT_OF_STOCK" | "PREORDER";
}

/** Transform one Meta catalog product into our CatalogProduct shape (null if no SKU). */
export function mapMetaProduct(p: MetaCatalogProduct): MappedProduct | null {
  const retailerId = (p.retailer_id ?? "").trim();
  if (!retailerId) return null;
  const { price, currency } = parseMetaPrice(p.price, p.currency);
  return {
    retailerId,
    title: (p.name ?? retailerId).trim(),
    description: p.description?.trim() || null,
    price,
    currency,
    imageUrl: p.image_url?.trim() || null,
    availability: mapMetaAvailability(p.availability),
  };
}

/** Map a batch, dropping entries without a retailer id. */
export function mapMetaProducts(list: MetaCatalogProduct[]): MappedProduct[] {
  return list.map(mapMetaProduct).filter((x): x is MappedProduct => x !== null);
}
