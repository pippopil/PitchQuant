import test from 'node:test';
import assert from 'node:assert/strict';
import { aggregateSignalsPassStats, resolveSignalOutcome } from './signalStats';
import type { FootballMatch, SavedPick, SignalAlert } from '../types/analytics';

const baseMatch: FootballMatch = {
  id: 'm-1',
  league: 'Премьер-лига',
  kickoffTime: 'Live 78′',
  status: 'live',
  weatherNote: 'Ясно',
  homeTeam: {
    name: 'Команда А',
    shortName: 'TMA',
    xgFor90: 1.8,
    xgAgainst90: 1.0,
    goalsFor90: 1.8,
    goalsAgainst90: 1.0,
    shotsOnTarget90: 5,
    bigChances90: 2.2,
    ppda: 10,
    possessionAvg: 55,
    over25Rate: 62,
    formLast5: ['W', 'W', 'D', 'W', 'L'],
  },
  awayTeam: {
    name: 'Команда Б',
    shortName: 'TMB',
    xgFor90: 1.4,
    xgAgainst90: 1.2,
    goalsFor90: 1.4,
    goalsAgainst90: 1.2,
    shotsOnTarget90: 4,
    bigChances90: 1.8,
    ppda: 11,
    possessionAvg: 45,
    over25Rate: 58,
    formLast5: ['D', 'W', 'L', 'W', 'D'],
  },
  live: {
    minute: 78,
    homeGoals: 2,
    awayGoals: 1,
    homeXG: 1.65,
    awayXG: 1.02,
    homeShotsOnTarget: 6,
    awayShotsOnTarget: 3,
    homeDangerousAttacks: 40,
    awayDangerousAttacks: 25,
    homeCorners: 6,
    awayCorners: 4,
    possessionHome: 56,
    redCardsHome: 0,
    redCardsAway: 0,
  },
  bookmakerLines: [{ line: 2.5, overOdds: 1.85, underOdds: 2.0 }],
  trendHistory: [],
};

const mkAlert = (overrides: Partial<SignalAlert>): SignalAlert => ({
  id: 'sig-1',
  ownerId: 'guest',
  matchId: 'm-1',
  matchLabel: 'Команда А — Команда Б',
  marketLabel: 'ТБ 2.5',
  valueEdge: 7.5,
  potentialRoi: 14.0,
  bookmakerOdds: 1.9,
  modelProbability: 64,
  acknowledged: true,
  createdAtIso: '2026-12-02T12:00:00.000Z',
  ...overrides,
});

test('resolveSignalOutcome detects cleared Over line, finished Under loss, and settled SavedPick', () => {
  const wonLiveOver = resolveSignalOutcome(
    { matchId: 'm-1', marketLabel: 'ТБ 2.5' },
    [baseMatch],
    []
  );
  assert.equal(wonLiveOver, 'won');

  const lostFinishedOver = resolveSignalOutcome(
    { matchId: 'm-2', marketLabel: 'ТБ 2.5' },
    [
      {
        ...baseMatch,
        id: 'm-2',
        status: 'finished',
        live: { ...baseMatch.live, minute: 90, homeGoals: 1, awayGoals: 1 },
      },
    ],
    []
  );
  assert.equal(lostFinishedOver, 'lost');

  const settledPick: SavedPick = {
    id: 'pick-1',
    ownerId: 'guest',
    matchId: 'm-3',
    matchLabel: 'X — Y',
    league: 'Лига',
    marketType: 'over',
    line: 1.5,
    modelProbability: 72,
    fairOdds: 1.39,
    bookmakerOdds: 1.55,
    valueEdge: 7.4,
    status: 'won',
    isLiveSnapshot: true,
    minuteAtPick: 60,
    scoreAtPick: '1:0',
    createdAtIso: '2026-12-02T12:00:00.000Z',
  };
  assert.equal(
    resolveSignalOutcome({ matchId: 'm-3', marketLabel: 'ТБ 1.5' }, [], [settledPick]),
    'won'
  );
});

test('aggregateSignalsPassStats filters by minRoiThreshold and isolates Value Edge > 5% pass stats', () => {
  const finishedLossMatch: FootballMatch = {
    ...baseMatch,
    id: 'm-2',
    status: 'finished',
    live: { ...baseMatch.live, minute: 90, homeGoals: 1, awayGoals: 0 },
  };
  const livePendingMatch: FootballMatch = {
    ...baseMatch,
    id: 'm-3',
    status: 'live',
    live: { ...baseMatch.live, minute: 50, homeGoals: 1, awayGoals: 1 },
  };

  const alerts: SignalAlert[] = [
    // Passes ROI >= 5, Value Edge > 5%, won (2:1 > 2.5)
    mkAlert({ id: 's1', matchId: 'm-1', marketLabel: 'ТБ 2.5', valueEdge: 8.4, potentialRoi: 16.2, modelProbability: 66 }),
    // Passes ROI >= 5, Value Edge > 5%, lost (1:0 finished on ТБ 2.5)
    mkAlert({ id: 's2', matchId: 'm-2', marketLabel: 'ТБ 2.5', valueEdge: 6.1, potentialRoi: 9.5, modelProbability: 60 }),
    // Passes ROI >= 5, Value Edge > 5%, pending (1:1 on ТБ 2.5)
    mkAlert({ id: 's3', matchId: 'm-3', marketLabel: 'ТБ 2.5', valueEdge: 5.5, potentialRoi: 11.0, modelProbability: 62 }),
    // Passes ROI >= 5, Value Edge === 5.0 (excluded from > 5%, included in comparison <= 5%)
    mkAlert({ id: 's4', matchId: 'm-3', marketLabel: 'ТБ 1.5', valueEdge: 5.0, potentialRoi: 8.0, modelProbability: 74 }),
    // Filtered out by minRoiThreshold (potentialRoi: 2.0 < 5)
    mkAlert({ id: 's5', matchId: 'm-1', marketLabel: 'ТБ 3.5', valueEdge: 12.0, potentialRoi: 2.0, modelProbability: 54 }),
  ];

  const stats = aggregateSignalsPassStats({
    alerts,
    minRoiThreshold: 5,
    matches: [baseMatch, finishedLossMatch, livePendingMatch],
    savedPicks: [],
  });

  assert.equal(stats.totalRecordedSignals, 5);
  assert.equal(stats.roiFilteredCount, 4);
  assert.equal(stats.filteredOutByRoiCount, 1);
  assert.equal(stats.edgeOver5Count, 3);
  assert.equal(stats.settledCount, 2);
  assert.equal(stats.wonCount, 1);
  assert.equal(stats.lostCount, 1);
  assert.equal(stats.pendingCount, 1);
  assert.equal(stats.actualPassRatePct, 50);
  assert.ok(stats.expectedPassRatePct !== null && stats.expectedPassRatePct > 55);
  assert.equal(stats.effectivePassRatePct, 50);
  assert.equal(stats.comparisonLe5Count, 1);
  assert.equal(stats.avgValueEdgePct, 6.7);
  assert.equal(stats.avgPotentialRoiPct, 12.2);
  assert.equal(stats.tierBreakdown.length, 1);
  assert.equal(stats.tierBreakdown[0].tierLabel, 'ТБ 2.5');
});

test('aggregateSignalsPassStats falls back to expectedPassRatePct when 0 signals are settled and handles empty state', () => {
  const pendingOnly = [
    mkAlert({ id: 'p1', matchId: 'unmatched', marketLabel: 'ТБ 2.5', valueEdge: 9.2, potentialRoi: 18.0, modelProbability: 68 }),
  ];

  const pendingStats = aggregateSignalsPassStats({
    alerts: pendingOnly,
    minRoiThreshold: 0,
    matches: [],
    savedPicks: [],
  });

  assert.equal(pendingStats.settledCount, 0);
  assert.equal(pendingStats.actualPassRatePct, null);
  assert.ok(pendingStats.expectedPassRatePct !== null && pendingStats.expectedPassRatePct > 60);
  assert.equal(pendingStats.effectivePassRatePct, pendingStats.expectedPassRatePct);

  const emptyStats = aggregateSignalsPassStats({
    alerts: pendingOnly,
    minRoiThreshold: 25,
    matches: [],
    savedPicks: [],
  });

  assert.equal(emptyStats.edgeOver5Count, 0);
  assert.equal(emptyStats.effectivePassRatePct, null);
  assert.equal(emptyStats.filteredOutByRoiCount, 1);
});
