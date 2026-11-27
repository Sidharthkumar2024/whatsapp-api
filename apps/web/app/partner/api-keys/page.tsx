import { redirect } from "next/navigation";

// Preserve old bookmarks without exposing credential tools in the partner workspace.
// Existing API-key data and backend routes remain available to authorized integrations.
export default function PartnerApiKeysPage() {
  redirect("/partner/customers");
}
