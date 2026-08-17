import { permanentRedirect } from "next/navigation";

export default function RetiredCustomerConsoleRedirectPage() {
  permanentRedirect("/tenants");
}
