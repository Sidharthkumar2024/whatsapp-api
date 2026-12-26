// Who sees which deals, companies and quotations (ADR-173).
//   Business admin: everything. Team lead: everything, unless their custom role
//   says "team", "own" or "none". Agent: own deals, or "none".
// A custom role can only narrow what its base role sees.
import type { NextFunction, Response } from "express";
import type { Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import type { RequestWithAuth } from "../middleware/auth";

export const CRM_SCOPES = ["all", "team", "own", "none"] as const;
export type CrmScope = (typeof CRM_SCOPES)[number];
type Actor = Pick<RequestWithAuth, "userRole" | "userId" | "customRole">;

/** Pure: the caller's reach in the CRM. */
export function crmScope({ userRole, customRole }: Pick<Actor, "userRole" | "customRole">): CrmScope {
  const set = customRole?.crmScope;
  if (userRole === "AGENT") return set === "none" ? "none" : "own";
  if (userRole === "TEAM_LEAD" && set && (CRM_SCOPES as readonly string[]).includes(set)) return set as CrmScope;
  return "all";
}

/** Spread into a deal `where`. Always a single AND, so it can't clash with other filters. */
export function dealScope(actor: Actor): { AND?: Prisma.LeadWhereInput[] } {
  const scope = crmScope(actor);
  const me = actor.userId ?? "";
  if (scope === "all") return {};
  if (scope === "none") return { AND: [{ id: { in: [] } }] };
  const teamId = actor.customRole?.teamId;
  if (scope === "team" && teamId) return { AND: [{ OR: [{ assigneeId: me }, { teamId }, { assignee: { is: { assignedTeamId: teamId } } }] }] };
  return { AND: [{ assigneeId: me }] };
}

/** Quotations follow the deal they belong to; ones without a deal follow their owner. */
export function quotationScope(actor: Actor): { AND?: Prisma.QuotationWhereInput[] } {
  const { AND } = dealScope(actor);
  if (!AND) return {};
  if (crmScope(actor) === "none") return { AND: [{ id: { in: [] } }] };
  return { AND: [{ OR: [{ ownerId: actor.userId ?? "" }, { lead: { is: { AND } } }] }] };
}

/** Router guard: roles set to "none" can't open the CRM at all. */
export function requireCrmAccess(req: RequestWithAuth, _res: Response, next: NextFunction) {
  next(crmScope(req) === "none" ? new ApiError(ErrorCodes.FORBIDDEN, 403, "Your role does not include sales and deals.") : undefined);
}
