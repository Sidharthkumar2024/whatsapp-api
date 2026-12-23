type Primitive = string | number | boolean | null | undefined;

export interface AnalyticsCsvRow {
  section: string;
  metric: string;
  value: Primitive;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

/**
 * Contact names come from strangers' WhatsApp profiles. Text that a spreadsheet
 * would run as a formula gets a leading apostrophe; numbers and phones stay as is.
 */
export function csvEscape(value: Primitive): string {
  const raw = value == null ? "" : String(value);
  const formula = typeof value === "string" && /^\s*[=+@-]|^[\t\r]/.test(raw) && !/^[+-]?[\d\s().,-]+$/.test(raw);
  const text = formula ? `'${raw}` : raw;
  if (!/[",\n\r]/.test(text)) return text;
  return `"${text.replace(/"/g, '""')}"`;
}

function pushRecordRows(
  rows: AnalyticsCsvRow[],
  section: string,
  record: Record<string, unknown>,
  prefix = "",
): void {
  for (const [key, value] of Object.entries(record)) {
    const metric = prefix ? `${prefix}.${key}` : key;
    if (isPlainRecord(value)) {
      pushRecordRows(rows, section, value, metric);
      continue;
    }
    if (Array.isArray(value)) {
      rows.push({ section, metric, value: JSON.stringify(value) });
      continue;
    }
    rows.push({ section, metric, value: value as Primitive });
  }
}

export function analyticsSummaryToCsvRows(
  summary: Record<string, unknown>,
): AnalyticsCsvRow[] {
  const rows: AnalyticsCsvRow[] = [
    { section: "Report", metric: "scope", value: summary.scope as Primitive },
    { section: "Report", metric: "generatedAt", value: new Date().toISOString() },
  ];

  const orderedSections = [
    ["Totals", summary.totals],
    ["Send Quota", summary.sendQuota],
    ["Plan Quotas", summary.planQuotas],
    ["Leads By Status", summary.leadsByStatus],
    ["Campaigns By Status", summary.campaignsByStatus],
  ] as const;

  for (const [section, value] of orderedSections) {
    if (isPlainRecord(value)) {
      pushRecordRows(rows, section, value);
    }
  }

  return rows;
}

export function csvRowsToString(rows: AnalyticsCsvRow[]): string {
  const header = ["Section", "Metric", "Value"];
  const lines = [
    header.map(csvEscape).join(","),
    ...rows.map((row) =>
      [row.section, row.metric, row.value].map(csvEscape).join(","),
    ),
  ];
  return `${lines.join("\n")}\n`;
}
