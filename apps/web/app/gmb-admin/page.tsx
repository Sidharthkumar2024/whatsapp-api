import { permanentRedirect } from "next/navigation";

export default function RetiredProductRedirectPage() {
  permanentRedirect("/tenants");
}
