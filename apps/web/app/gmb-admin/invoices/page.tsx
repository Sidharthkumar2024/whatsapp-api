import { permanentRedirect } from "next/navigation";

export default function RetiredInvoiceConsoleRedirectPage() {
  permanentRedirect("/payments");
}
