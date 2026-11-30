import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeMatch,
  computeMarketHistoricalRoi,
  computePrematchLambdas,
  computeSignalHistoricalRoi,
  dixonColesTau,
  filterAlertsByMinRoi,
  parseMarketLabel,
  poissonPMF,
  simulateMatchTick,
} from './goalModel';
import type { FootballMatch } from '../types/analytics';

const samplePrematch: FootballMatch = {
  id: 'epl-ars-liv',
  league: 'Англия · Премьер-лига',
  kickoffTime: '22:00',
  status: 'prematch',
  weatherNote: 'Ясно · +12°C',
  homeTeam: {
    name: 'Арсенал',
    shortName: 'ARS',
    xgFor90: 2.08,
    xgAgainst90: 0.88,
    goalsFor90: 2.15,
    goalsAgainst90: 0.9,
    shotsOnTarget90: 5.8,
    bigChances90: 2.9,
    ppda: 8.6,
    possessionAvg: 59,
    over25Rate: 68,
    formLast5: ['W', 'W', 'D', 'W', 'W'],
  },
  awayTeam: {
    name: 'Ливерпуль',
    shortName: 'LIV',
    xgFor90: 2.02,
    xgAgainst90: 0.96,
    goalsFor90: 2.1,
    goalsAgainst90: 1.0,
    shotsOnTarget90: 5.6,
    bigChances90: 2.8,
    ppda: 8.9,
    possessionAvg: 57,
    over25Rate: 70,
    formLast5: ['W', 'D', 'W', 'W', 'L'],
  },
  live: {
    minute: 0,
    homeGoals: 0,
    awayGoals: 0,
    homeXG: 0,
    awayXG: 0,
    homeShotsOnTarget: 0,
    awayShotsOnTarget: 0,
    homeDangerousAttacks: 0,
    awayDangerousAttacks: 0,
    homeCorners: 0,
    awayCorners: 0,
    possessionHome: 50,
    redCardsHome: 0,
    redCardsAway: 0,
  },
  bookmakerLines: [
    { line: 1.5, overOdds: 1.24, underOdds: 4.1 },
    { line: 2.5, overOdds: 1.88, underOdds: 1.98 },
    { line: 3.5, overOdds: 2.95, underOdds: 1.4 },
  ],
  trendHistory: [],
};

test('poissonPMF returns valid probability distribution summing near 1', () => {
  let sum = 0;
  for (let k = 0; k <= 8; k++) {
    sum += poissonPMF(k, 1.45);
  }
  assert.ok(sum > 0.999 && sum <= 1.0001);
});

test('dixonColesTau adjusts low-score cells without collapsing', () => {
  const t00 = dixonColesTau(0, 0, 1.5, 1.3, -0.07);
  const t22 = dixonColesTau(2, 2, 1.5, 1.3, -0.07);
  assert.ok(t00 > 1.0);
  assert.equal(t22, 1);
});

test('computePrematchLambdas produces realistic positive expected goals for attacking teams', () => {
  const res = computePrematchLambdas(samplePrematch.homeTeam, samplePrematch.awayTeam);
  assert.ok(res.lambdaHome > 1.2 && res.lambdaHome < 2.6);
  assert.ok(res.lambdaAway > 1.0 && res.lambdaAway < 2.4);
  assert.equal(res.features.length, 4);
});

test('analyzeMatch computes consistent Over/Under probabilities summing to 100%', () => {
  const analysis = analyzeMatch(samplePrematch);
  assert.equal(analysis.markets.length, 3);
  for (const m of analysis.markets) {
    assert.ok(Math.abs(m.overProb + m.underProb - 100) <= 0.25);
  }
  const distSum = analysis.goalDistribution.reduce((s, b) => s + b.probability, 0);
  assert.ok(distSum > 98 && distSum <= 100.5);
  assert.ok(analysis.topRecommendation !== null);
});

test('analyzeMatch marks already-cleared live lines as settled over_won', () => {
  const liveHighScore: FootballMatch = {
    ...samplePrematch,
    status: 'live',
    live: {
      ...samplePrematch.live,
      minute: 62,
      homeGoals: 2,
      awayGoals: 1,
      homeXG: 1.85,
      awayXG: 1.12,
      homeShotsOnTarget: 6,
      awayShotsOnTarget: 4,
      homeDangerousAttacks: 44,
      awayDangerousAttacks: 31,
    },
  };
  const analysis = analyzeMatch(liveHighScore);
  const line15 = analysis.markets.find((m) => m.line === 1.5);
  const line25 = analysis.markets.find((m) => m.line === 2.5);
  const line35 = analysis.markets.find((m) => m.line === 3.5);
  assert.equal(line15?.settledState, 'over_won');
  assert.equal(line25?.settledState, 'over_won');
  assert.equal(line35?.settledState, 'open');
  assert.ok(line35 && line35.overProb > 0 && line35.overProb < 100);
});

test('simulateMatchTick advances minute and appends trend point deterministically with fixed rng', () => {
  const liveMatch: FootballMatch = {
    ...samplePrematch,
    status: 'live',
    live: { ...samplePrematch.live, minute: 38, homeXG: 0.85, awayXG: 0.62 },
  };
  const { updated } = simulateMatchTick(liveMatch, () => 0.99);
  assert.equal(updated.live.minute, 40);
  assert.equal(updated.trendHistory.length, 1);
  assert.equal(updated.trendHistory[0].minute, 40);
});

test('analyzeMatch prioritizes Over (ТБ) recommendation when playable Over line exists', () => {
  const matchWithHigherUnderEdge: FootballMatch = {
    ...samplePrematch,
    bookmakerLines: [
      { line: 2.5, overOdds: 1.86, underOdds: 2.35 },
      { line: 3.5, overOdds: 3.05, underOdds: 1.48 },
    ],
  };
  const analysis = analyzeMatch(matchWithHigherUnderEdge);
  assert.ok(analysis.topRecommendation !== null);
  assert.equal(analysis.topRecommendation?.marketType, 'over');
  assert.ok(analysis.topRecommendation?.label.startsWith('ТБ'));
});

test('computeMarketHistoricalRoi returns positive ROI for positive-EV Over 2.5 and negative ROI for overpriced line', () => {
  const valueSpot = computeMarketHistoricalRoi({
    side: 'over',
    line: 2.5,
    modelProbPct: 65,
    bookmakerOdds: 1.85,
    isLive: false,
  });
  assert.ok(valueSpot.potentialRoi > 15);
  assert.ok(valueSpot.historicalWinRate > 60);
  assert.equal(valueSpot.sampleSize, 1140);

  const badSpot = computeMarketHistoricalRoi({
    side: 'under',
    line: 2.5,
    modelProbPct: 40,
    bookmakerOdds: 1.75,
    isLive: true,
  });
  assert.ok(badSpot.potentialRoi < -15);

  const analysis = analyzeMatch(samplePrematch);
  assert.ok(typeof analysis.markets[1].overPotentialRoi === 'number');
  assert.ok(typeof analysis.topRecommendation?.potentialRoi === 'number');
});

test('parseMarketLabel, computeSignalHistoricalRoi, and filterAlertsByMinRoi filter signals accurately', () => {
  assert.deepEqual(parseMarketLabel('ТБ 3.5'), { side: 'over', line: 3.5 });
  assert.deepEqual(parseMarketLabel('ТМ 2.5'), { side: 'under', line: 2.5 });

  const highRoiSignal = { id: 'a1', marketLabel: 'ТБ 2.5', modelProbability: 66, bookmakerOdds: 1.9 };
  const lowRoiSignal = { id: 'a2', marketLabel: 'ТМ 2.5', modelProbability: 52, bookmakerOdds: 1.7 };

  const highStats = computeSignalHistoricalRoi(highRoiSignal);
  const lowStats = computeSignalHistoricalRoi(lowRoiSignal);
  assert.ok(highStats.potentialRoi > 15);
  assert.ok(lowStats.potentialRoi < 0);

  const filtered = filterAlertsByMinRoi([highRoiSignal, lowRoiSignal], 10);
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].id, 'a1');
});

