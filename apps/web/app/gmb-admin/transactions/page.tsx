import { permanentRedirect } from "next/navigation";

export default function RetiredTransactionsConsoleRedirectPage() {
  permanentRedirect("/payments");
}
