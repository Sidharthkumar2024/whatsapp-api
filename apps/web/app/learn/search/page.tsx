import type { Metadata } from "next";
import { LearnHub } from "../LearnHub";

export const metadata: Metadata = {
  title: "Search Learn",
  description: "Search Nexa Flow guides and API documentation.",
};

export default function LearnSearchPage() {
  return <LearnHub searchOnly />;
}
