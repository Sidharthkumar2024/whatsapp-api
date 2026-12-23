import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { INDUSTRIES } from "../industries";
import stage from "../v3/stage.module.css";
import { DriftRows } from "./Proof";

export function IndustryWall() {
  return <section id="industries" aria-labelledby="industries-title" className={`${stage.section} scroll-mt-20`}>
    <div className={stage.inner}><div className={stage.head}><h2 id="industries-title">Made for <em>the way you work</em></h2><p>Choose your business to see sample messages and a setup that fits.</p></div></div>
    <DriftRows rows={2} items={INDUSTRIES.map(({ slug, name, icon: Icon }) => {
      const inside = <><Icon size={24} aria-hidden="true" /><b>{name}</b></>;
      return { key: slug, node: <Link href={`/industries/${slug}`}>{inside}</Link>, copy: <Link href={`/industries/${slug}`} tabIndex={-1}>{inside}</Link> };
    })} />
    <p className="mt-10 text-center"><Link href="/industries" className={stage.second}>See all industries<ArrowRight size={16} aria-hidden="true" /></Link></p>
  </section>;
}
