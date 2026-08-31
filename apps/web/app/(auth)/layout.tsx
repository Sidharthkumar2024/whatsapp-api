import { AuthExperienceShell } from "../../src/components/AuthExperienceShell";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return <AuthExperienceShell>{children}</AuthExperienceShell>;
}
