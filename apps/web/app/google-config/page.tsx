import { permanentRedirect } from "next/navigation";

export default function RetiredGoogleBusinessConfigRedirectPage() {
  permanentRedirect("/platform-settings");
}
