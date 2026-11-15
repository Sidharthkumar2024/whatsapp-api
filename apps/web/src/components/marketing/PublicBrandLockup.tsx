import Image from "next/image";
import { COMPANY_BRAND, PRODUCT_NAME } from "../../lib/brand";

export function PublicBrandLockup({ dark = false }: { dark?: boolean }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-2.5">
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-[#dde7d3] bg-[#f5f8ef]">
        <Image src="/brand/nexadly-mark.png" width={32} height={32} alt="" />
      </span>
      <span className="flex flex-col gap-0.5 whitespace-nowrap leading-tight">
        <span className={`text-base font-extrabold tracking-tight ${dark ? "text-white" : "text-[#17271b]"}`}>
          {PRODUCT_NAME}
        </span>
        <span className={`text-xs font-semibold ${dark ? "text-[#cedec7]" : "text-[#55664f]"}`}>
          by {COMPANY_BRAND}
        </span>
      </span>
    </span>
  );
}
