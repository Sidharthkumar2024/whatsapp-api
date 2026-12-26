import Link from "next/link";
import { FilmLibrary } from "../../src/components/marketing/experience/FilmLibrary";
import { featurePages } from "../../src/components/marketing/data";
import { MarketingPageShell } from "../../src/components/marketing/MarketingShell";
import { GuidedTour } from "../../src/components/marketing/experience/GuidedTour";
import { ChatbotStage } from "../../src/components/marketing/motion/ChatbotStage";
import { IconField } from "../../src/components/marketing/v3/IconField";
import { TourFilm } from "../../src/components/marketing/motion/TourFilm";
import { TOUR_LENGTH, TOUR_SECONDS } from "../../src/components/marketing/motion/tourChapters";
import stage from "../../src/components/marketing/v3/stage.module.css";
import styles from "../../src/components/marketing/experience/experience.module.css";
import { PublicBreadcrumbs, PublicVideo } from "../../src/components/marketing/PublicStructuredData";
import { publicPageMetadata } from "../../src/lib/publicSeo";
export const metadata=publicPageMetadata("/product-tour","Take the Nexadly product tour","See how to create an account, connect WhatsApp with Meta and use each feature. Then try the inbox, chatbot, campaigns and bookings yourself.");

export default function ProductTour() {
  return <MarketingPageShell light>
    <PublicBreadcrumbs items={[{ label: "Home", path: "/" }, { label: "Product tour", path: "/product-tour" }]} />
    <PublicVideo name="Full Nexadly product tour" description="Create an account, connect WhatsApp with Meta, and see what each feature is for." path="/demos/nexadly-full-tour" poster="/demos/nexadly-full-tour-poster.jpg" seconds={TOUR_SECONDS} uploaded="2026-12-25T00:00:00+05:30" />
    <section className={stage.section} aria-labelledby="tour-title"><div className={stage.inner}>
      <div className={stage.head}><h1 id="tour-title">See inside <em>the real Nexadly</em></h1><p>Create an account, connect WhatsApp with Meta, and see what each feature is for. {TOUR_LENGTH}, with a spoken guide and captions.</p></div>
      <TourFilm />
      <div className={styles.linkRow}><a href="#chatbot">See the chatbot →</a><a href="#guided-tour">Try each step yourself →</a><a href="#films">Browse short films →</a><a href="/demos/nexadly-full-tour.mp4" download>Download the film →</a></div>
      <p className="mt-6 text-[15px] text-[#4b5563]">The shop, names, orders and figures are samples. No message was sent to a real customer.</p>
    </div></section>
    <section id="chatbot" aria-labelledby="tour-chatbot-title" className={`${stage.dark} ${stage.section} scroll-mt-20`}><IconField />
      <div className={stage.inner}><div className={stage.head}><h2 id="tour-chatbot-title" style={{ color: "#fff" }}>Watch a chatbot <em style={{ color: "#86efac" }}>do the work</em></h2><p style={{ color: "#d3e3d9" }}>Pick a sample. The builder is on the left and the customer’s phone is on the right.</p></div>
        <ChatbotStage />
        <p className="mt-10 text-center"><Link href="/features/workflows" className={stage.second}>See every chatbot step</Link></p></div>
    </section>
    <GuidedTour />
    <FilmLibrary films={Object.entries(featurePages).map(([slug, feature]) => ({ slug, title: feature.title, planned: feature.status === "coming-soon" }))} />
  </MarketingPageShell>;
}
