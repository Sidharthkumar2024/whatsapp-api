import { permanentRedirect } from "next/navigation";

export default function LegacyPartnerTeamPage() {
  permanentRedirect("/partner/team-members");
}
