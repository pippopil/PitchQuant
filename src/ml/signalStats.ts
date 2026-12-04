import {
  computeSignalHistoricalRoi,
  filterAlertsByMinRoi,
  parseMarketLabel,
  roundTo,
} from './goalModel';
import type {
  FootballMatch,
  SavedPick,
  SignalAlert,
  SignalOutcome,
} from '../types/analytics';

export interface SignalTierStat {
  tierLabel: string;
  count: number;
  settledCount: number;
  wonCount: number;
  actualPassRatePct: number | null;
  expectedPassRatePct: number;
  avgRoiPct: number;
}

export interface AggregatedSignalsPassStats {
  minRoiThreshold: number;
  valueEdgeThreshold: number;
  totalRecordedSignals: number;
  roiFilteredCount: number;
  filteredOutByRoiCount: number;
  edgeOver5Count: number;
  settledCount: number;
  wonCount: number;
  lostCount: number;
  pendingCount: number;
  actualPassRatePct: number | null;
  expectedPassRatePct: number | null;
  effectivePassRatePct: number | null;
  avgValueEdgePct: number | null;
  avgPotentialRoiPct: number | null;
  comparisonLe5Count: number;
  comparisonLe5ExpectedPassPct: number | null;
  tierBreakdown: SignalTierStat[];
}

export function resolveSignalOutcome(
  alert: Pick<SignalAlert, 'matchId' | 'marketLabel' | 'outcome'>,
  matches: FootballMatch[],
  savedPicks: SavedPick[]
): SignalOutcome {
  if (alert.outcome === 'won' || alert.outcome === 'lost') {
    return alert.outcome;
  }

  const { side, line } = parseMarketLabel(alert.marketLabel);

  const match = matches.find((m) => m.id === alert.matchId);
  if (match) {
    const totalGoals = match.live.homeGoals + match.live.awayGoals;
    if (side === 'over') {
      if (totalGoals > line) return 'won';
      if (match.status === 'finished' && totalGoals < line) return 'lost';
    } else {
      if (totalGoals > line) return 'lost';
      if (match.status === 'finished' && totalGoals < line) return 'won';
    }
  }

  const matchingPick = savedPicks.find(
    (p) =>
      p.matchId === alert.matchId &&
      p.marketType === side &&
      Math.abs(p.line - line) < 0.01 &&
      (p.status === 'won' || p.status === 'lost')
  );
  if (matchingPick) {
    return matchingPick.status === 'won' ? 'won' : 'lost';
  }

  return 'pending';
}

export function aggregateSignalsPassStats(params: {
  alerts: SignalAlert[];
  minRoiThreshold: number;
  matches: FootballMatch[];
  savedPicks: SavedPick[];
  valueEdgeThreshold?: number;
}): AggregatedSignalsPassStats {
  const {
    alerts,
    minRoiThreshold,
    matches,
    savedPicks,
    valueEdgeThreshold = 5,
  } = params;

  const roiFiltered = filterAlertsByMinRoi(alerts, minRoiThreshold);
  const filteredOutByRoiCount = Math.max(0, alerts.length - roiFiltered.length);

  const enriched = roiFiltered.map((alert) => {
    const roiInfo = computeSignalHistoricalRoi(alert);
    const potentialRoi =
      typeof alert.potentialRoi === 'number' && Number.isFinite(alert.potentialRoi)
        ? alert.potentialRoi
        : roiInfo.potentialRoi;
    const outcome = resolveSignalOutcome(alert, matches, savedPicks);
    return {
      alert,
      potentialRoi,
      historicalWinRate: roiInfo.historicalWinRate,
      marketTierLabel: roiInfo.marketTierLabel,
      outcome,
    };
  });

  const edgeOver5 = enriched.filter((item) => item.alert.valueEdge > valueEdgeThreshold);
  const comparisonLe5 = enriched.filter((item) => item.alert.valueEdge <= valueEdgeThreshold);

  const settled = edgeOver5.filter(
    (item) => item.outcome === 'won' || item.outcome === 'lost'
  );
  const wonCount = settled.filter((item) => item.outcome === 'won').length;
  const lostCount = settled.filter((item) => item.outcome === 'lost').length;
  const pendingCount = edgeOver5.length - settled.length;

  const actualPassRatePct =
    settled.length > 0 ? roundTo((wonCount / settled.length) * 100, 1) : null;

  const expectedPassRatePct =
    edgeOver5.length > 0
      ? roundTo(
          edgeOver5.reduce((sum, item) => sum + item.historicalWinRate, 0) / edgeOver5.length,
          1
        )
      : null;

  const effectivePassRatePct =
    actualPassRatePct !== null ? actualPassRatePct : expectedPassRatePct;

  const avgValueEdgePct =
    edgeOver5.length > 0
      ? roundTo(
          edgeOver5.reduce((sum, item) => sum + item.alert.valueEdge, 0) / edgeOver5.length,
          1
        )
      : null;

  const avgPotentialRoiPct =
    edgeOver5.length > 0
      ? roundTo(
          edgeOver5.reduce((sum, item) => sum + item.potentialRoi, 0) / edgeOver5.length,
          1
        )
      : null;

  const comparisonLe5ExpectedPassPct =
    comparisonLe5.length > 0
      ? roundTo(
          comparisonLe5.reduce((sum, item) => sum + item.historicalWinRate, 0) /
            comparisonLe5.length,
          1
        )
      : null;

  const tierMap = new Map<string, typeof edgeOver5>();
  for (const item of edgeOver5) {
    const arr = tierMap.get(item.marketTierLabel) ?? [];
    arr.push(item);
    tierMap.set(item.marketTierLabel, arr);
  }

  const tierBreakdown: SignalTierStat[] = Array.from(tierMap.entries())
    .map(([tierLabel, items]) => {
      const tierSettled = items.filter(
        (i) => i.outcome === 'won' || i.outcome === 'lost'
      );
      const tierWon = tierSettled.filter((i) => i.outcome === 'won').length;
      return {
        tierLabel,
        count: items.length,
        settledCount: tierSettled.length,
        wonCount: tierWon,
        actualPassRatePct:
          tierSettled.length > 0
            ? roundTo((tierWon / tierSettled.length) * 100, 1)
            : null,
        expectedPassRatePct: roundTo(
          items.reduce((s, i) => s + i.historicalWinRate, 0) / items.length,
          1
        ),
        avgRoiPct: roundTo(
          items.reduce((s, i) => s + i.potentialRoi, 0) / items.length,
          1
        ),
      };
    })
    .sort((a, b) => b.count - a.count || b.expectedPassRatePct - a.expectedPassRatePct);

  return {
    minRoiThreshold,
    valueEdgeThreshold,
    totalRecordedSignals: alerts.length,
    roiFilteredCount: roiFiltered.length,
    filteredOutByRoiCount,
    edgeOver5Count: edgeOver5.length,
    settledCount: settled.length,
    wonCount,
    lostCount,
    pendingCount,
    actualPassRatePct,
    expectedPassRatePct,
    effectivePassRatePct,
    avgValueEdgePct,
    avgPotentialRoiPct,
    comparisonLe5Count: comparisonLe5.length,
    comparisonLe5ExpectedPassPct,
    tierBreakdown,
  };
}
