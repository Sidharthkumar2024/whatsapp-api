// The landing preview became the home page; keep old links working.

import { permanentRedirect } from "next/navigation";

export default function LandingPreviewPage() {
  permanentRedirect("/");
}
