// Pure: summary numbers for the pipeline board's number cards.

export interface KpiStage { kind: string; count: number; totalValue: number; winPercent: number }

export interface PipelineKpis {
  openValue: number;
  weightedValue: number;
  openDeals: number;
  wonValue: number;
  wonDeals: number;
  /** Won ÷ (won + lost) deals on the board, as a whole percent; null with none closed. */
  winRate: number | null;
  /** Value per open stage, in board order, for the mini chart. */
  openValueByStage: number[];
  dealsByStage: number[];
}

export function pipelineKpis(stages: readonly KpiStage[]): PipelineKpis {
  const open = stages.filter((s) => s.kind === "OPEN");
  const won = stages.filter((s) => s.kind === "WON");
  const lost = stages.filter((s) => s.kind === "LOST");
  const sum = (list: readonly KpiStage[], pick: (s: KpiStage) => number) => list.reduce((total, s) => total + pick(s), 0);
  const wonDeals = sum(won, (s) => s.count);
  const closed = wonDeals + sum(lost, (s) => s.count);
  return {
    openValue: sum(open, (s) => s.totalValue),
    weightedValue: Math.round(sum(open, (s) => (s.totalValue * s.winPercent) / 100)),
    openDeals: sum(open, (s) => s.count),
    wonValue: sum(won, (s) => s.totalValue),
    wonDeals,
    winRate: closed > 0 ? Math.round((wonDeals / closed) * 100) : null,
    openValueByStage: open.map((s) => s.totalValue),
    dealsByStage: stages.map((s) => s.count),
  };
}
