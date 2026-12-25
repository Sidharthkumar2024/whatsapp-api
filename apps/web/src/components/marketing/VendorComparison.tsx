import { COMPARISONS, VENDORS, VENDORS_CHECKED, VENDOR_PRICES, vendorRows } from "../../content/comparisons";
import { PRODUCT_NAME } from "../../lib/brand";
import { OptionTable } from "./OptionTable";

/** Nexadly beside Interakt, Wati and AiSensy, or beside just one of them. */
export function VendorComparison({ only }: { only?: (typeof VENDORS)[number] }) {
  const shown = VENDORS.filter((slug) => !only || slug === only);
  const pick = <T,>(cells: readonly T[]) => cells.filter((_, i) => i === 0 || shown.includes(VENDORS[i - 1]));
  const vendors = shown.map((slug) => COMPARISONS.find((c) => c.slug === slug)!);
  return (
    <div>
      <OptionTable
        caption={`${PRODUCT_NAME} compared with ${vendors.map((v) => v.name).join(", ")}`}
        columns={[PRODUCT_NAME, ...vendors.map((v) => v.name)]}
        rows={vendorRows().map(({ feature, cells }) => ({ feature, cells: pick(cells) }))}
        textRow={{ label: "Entry marketing plan, before tax", values: pick(VENDOR_PRICES) }}
      />
      <p className="mt-4 text-sm leading-6 text-[#4b5563]">
        Read from each company&apos;s public pricing page on {VENDORS_CHECKED}:{" "}
        {vendors.map((v, i) => <span key={v.slug}>{i > 0 && ", "}<a className="underline underline-offset-4" href={v.pricing} target="_blank" rel="noreferrer">{v.name}</a></span>)}.
        {" "}&ldquo;Not stated&rdquo; means we didn&apos;t find it there, not that it is missing. Plans differ in size, and Meta&apos;s message charges are separate. Check current terms before you buy. Names belong to their owners, who have no link with {PRODUCT_NAME}.
      </p>
    </div>
  );
}
