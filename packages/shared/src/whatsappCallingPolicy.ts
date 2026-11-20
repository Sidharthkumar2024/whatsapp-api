export const CALLING_DAYS = ["SUNDAY","MONDAY","TUESDAY","WEDNESDAY","THURSDAY","FRIDAY","SATURDAY"] as const;
export interface CallingDailyRange { day: number; open: string; close: string }
export interface CallingPolicyConfig {
  mode: "ANYTIME" | "BUSINESS_HOURS" | "CUSTOM";
  timezone: string;
  weekly: CallingDailyRange[];
  /** Closed locally. Existing Meta holiday-hour overrides are preserved, not reinterpreted. */
  closedDates: string[];
  iconVisible: boolean;
  routing: "EVERYONE" | "TEAM" | "AGENTS";
  teamId: string | null;
  agentIds: string[];
  unattended: "RING" | "DECLINE";
}
export interface CallingMetaSnapshot {
  status: "ENABLED" | "DISABLED";
  iconVisible: boolean;
  hours: { enabled: boolean; timezone: string; weekly: CallingDailyRange[]; holidays: Array<{ date: string; start_time: string; end_time: string }> };
  sipEnabled: boolean;
}
export interface CallingPolicyView {
  version: number;
  config: CallingPolicyConfig;
  activeConfig: CallingPolicyConfig | null;
  syncState: "DRAFT" | "APPLYING" | "VERIFIED" | "UNKNOWN" | "DIFFERENT";
  meta: CallingMetaSnapshot | null;
  metaCheckedAt: string | null;
  ringMyPanel: boolean;
  teams: Array<{ id: string; name: string }>;
  members: Array<{ id: string; name: string; role: string; teamId: string | null }>;
  businessHours: { enabled: boolean; timezone: string; supported: boolean; reason: string | null; weekly: CallingDailyRange[]; closedDates: string[] };
}
