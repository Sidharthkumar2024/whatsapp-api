import Image from "next/image";
import { PRODUCT_NAME } from "../../lib/brand";

/** Official Nexadly mark with the shared public product identity. */
export function PublicBrandLockup({ dark = false, themed = false }: { dark?: boolean; /** Follow the workspace light or dark theme. */ themed?: boolean }) {
  return <span className="inline-flex shrink-0 items-center gap-3">
    <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-lg ${dark ? "bg-white/10" : "bg-[#f5f8ef]"}`}><Image src="/brand/nexadly-mark.png" width={36} height={36} alt="" className="h-9 w-9 object-contain" /></span>
    <span className="flex flex-col gap-1 whitespace-nowrap leading-none">
      <span className={`text-[21px] font-semibold tracking-[-0.045em] ${themed ? "text-[var(--nx-text)]" : dark ? "text-white" : "text-[#17271b]"}`}>{PRODUCT_NAME}</span>
      <span className={`text-[10px] font-medium max-[359px]:hidden tracking-[0.025em] ${themed ? "text-[var(--nx-muted)]" : dark ? "text-[#cedec7]" : "text-[#55664f]"}`}>WhatsApp for business</span>
    </span>
  </span>;
}
