import { permanentRedirect } from "next/navigation";

export default function RetiredPartnerConsoleRedirectPage() {
  permanentRedirect("/partner-overview");
}
