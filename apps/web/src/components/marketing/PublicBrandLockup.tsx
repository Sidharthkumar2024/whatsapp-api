import { COMPANY_BRAND, PRODUCT_NAME } from "../../lib/brand";

/** A typographic public lockup, shared by the marketing header and footer. */
export function PublicBrandLockup({ dark = false }: { dark?: boolean }) {
  return <span className="inline-flex shrink-0 items-center gap-3">
    <span aria-hidden="true" className="h-8 w-1 rounded-sm bg-[#238354]" />
    <span className="flex flex-col gap-1 whitespace-nowrap leading-none">
      <span className={`text-[21px] font-semibold tracking-[-0.045em] ${dark ? "text-white" : "text-[#17271b]"}`}>{PRODUCT_NAME}</span>
      <span className={`text-[10px] font-medium tracking-[0.025em] ${dark ? "text-[#cedec7]" : "text-[#55664f]"}`}>by {COMPANY_BRAND}</span>
    </span>
  </span>;
}
