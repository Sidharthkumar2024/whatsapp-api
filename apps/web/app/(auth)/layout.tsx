import { headers } from "next/headers";
import { AuthExperienceShell } from "../../src/components/AuthExperienceShell";
import { whatsappHref } from "../../src/lib/platformOrigins";

export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  const host = (await headers()).get("host");
  const homeHref = whatsappHref("/", host ? `https://${host}` : "");
  return <AuthExperienceShell homeHref={homeHref}>{children}</AuthExperienceShell>;
}
