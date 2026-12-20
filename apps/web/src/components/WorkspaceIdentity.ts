import { createContext } from "react";
import type { AuthUserPublic } from "@nexaflow/shared";

export const WorkspaceIdentity = createContext<string | null>(null);
export function workspaceIdentity(user: AuthUserPublic) {
  return JSON.stringify([user.tenantId, user.id, user.role]);
}
