export interface Paged<T> { items: T[]; total: number; page: number; limit: number }

export interface CompanyDetails {
  id: string;
  name: string;
  phoneNumber: string | null;
  email: string | null;
  website: string | null;
  industry: string | null;
  address: string | null;
  gstin: string | null;
  notes: string | null;
}

export interface CompanyRow extends CompanyDetails { contacts: number; openDeals: number; openValue: number }

export interface CompanyDeal {
  id: string;
  title: string;
  value: number | null;
  closedAt: string | null;
  closedWonAt: string | null;
  expectedCloseAt: string | null;
  stage: { name: string; color: string } | null;
  contact: { id: string; name: string };
  assignee: { id: string; name: string } | null;
}

export interface CompanyFull extends CompanyDetails {
  contacts: Array<{ id: string; name: string; phoneNumber: string; email: string | null; lastInteractionAt: string | null }>;
  deals: CompanyDeal[];
}
