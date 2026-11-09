import type { AuthUser } from "./api";

export function canViewAssignedAgentTasks(user: AuthUser | null): boolean {
  return Boolean(user?.tenantId && (user.role === "AGENT" || user.role === "TEAM_LEAD"));
}
