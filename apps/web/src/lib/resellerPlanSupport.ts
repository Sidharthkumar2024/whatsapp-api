export const resellerPlanSupportParam = "resellerPlan";

export function resellerPlanSupportHref(planId: string) {
  return `/dashboard/support?${new URLSearchParams({ [resellerPlanSupportParam]: planId })}`;
}
