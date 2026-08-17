import { permanentRedirect } from "next/navigation";

export default function RetiredApiConsoleRedirectPage() {
  permanentRedirect("/secret-vault");
}
