export type StageKind = "OPEN" | "WON" | "LOST";

export interface Stage {
  id: string;
  name: string;
  color: string;
  winPercent: number;
  kind: StageKind;
  sortOrder: number;
}

export interface Pipeline {
  id: string;
  name: string;
  isDefault: boolean;
  stages: Stage[];
  _count?: { leads: number };
}

export interface DealCard {
  id: string;
  title: string;
  value: number | null;
  stageId: string | null;
  status: string;
  assigneeId: string | null;
  expectedCloseAt: string | null;
  dealTags: string[];
  lostReason: string | null;
  createdAt: string;
  stageEnteredAt: string | null;
  contact: { id: string; name: string; phoneNumber: string };
  assignee: { id: string; name: string } | null;
  company?: { id: string; name: string } | null;
}

export interface BoardStage extends Stage {
  count: number;
  totalValue: number;
  deals: DealCard[];
}

export interface DealField {
  key: string;
  label: string;
  type: "TEXT" | "NUMBER" | "DATE" | "DROPDOWN";
  options: string[];
}

export interface Member { id: string; name: string }

export const LOST_REASONS = ["Price too high", "Chose a competitor", "No reply", "Not ready to buy", "Wrong fit"];

export const inr = (n: number | null | undefined) =>
  n == null ? "—" : `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;

export const shortDate = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" }) : "";
