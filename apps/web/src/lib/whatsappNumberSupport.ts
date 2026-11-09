export const numberHealthReportParam = "numberHealthReport";

// Workspace WabaNumber IDs are generated CUIDs, separate from Meta phone IDs.
export function isWorkspaceNumberId(value: string): boolean {
  return /^c[a-z0-9]{24}$/.test(value);
}
