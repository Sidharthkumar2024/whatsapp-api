import { publicPageMetadata } from "../../src/lib/publicSeo";
import type { Metadata } from "next";
import { LearnHub } from "./LearnHub";

export const metadata: Metadata = publicPageMetadata("/learn", "Learn", "Nexa Flow guides for WhatsApp setup, Inbox, automation, campaigns and the Developer API.");

export default function LearnPage() {
  return <LearnHub />;
}
