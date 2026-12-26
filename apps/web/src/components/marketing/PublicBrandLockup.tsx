import { NexadlyLogo } from "../NexadlyLogo";

/** Official Nexadly logo with the shared public product line. */
export function PublicBrandLockup({ dark = false, themed = false }: { dark?: boolean; /** Follow the workspace light or dark theme. */ themed?: boolean }) {
  return <span className="inline-flex shrink-0 flex-col gap-1 whitespace-nowrap leading-none">
    <NexadlyLogo tone={themed ? "auto" : dark ? "light" : "dark"} height={30} />
    <span className={`text-[10px] font-medium max-[359px]:hidden tracking-[0.025em] ${themed ? "text-[var(--nx-muted)]" : dark ? "text-[#cedec7]" : "text-[#55664f]"}`}>WhatsApp for business</span>
  </span>;
}
