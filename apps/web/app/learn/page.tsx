import { publicPageMetadata } from "../../src/lib/publicSeo";
import type { Metadata } from "next";
import { LearnHub } from "./LearnHub";

export const metadata: Metadata = publicPageMetadata("/learn", "Learn", "Nexadly guides for WhatsApp, SMS and email campaigns, Instagram chatbots, YouTube publishing and replies, and the Developer API.");

export default function LearnPage() {
  return <LearnHub />;
}
