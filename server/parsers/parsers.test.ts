import test from 'node:test';
import assert from 'node:assert/strict';
import { parseFlashscoreFeed, parseFlashscoreStats } from './flashscore.ts';
import { parseFonbetPayload } from './fonbet.ts';
import { parseBetboomPayload } from './betboom.ts';
import { parseOnexstavkaPayload } from './onexstavka.ts';
import {
  areTeamsMatching,
  mergeExternalBookmakerEvents,
  normalizeTeamName,
  reconcileWithAlternativeData,
} from './aggregator.ts';
import {
  compareXgGapWithLeagueBaseline,
  computeXgGap,
  getLeagueHistoricalXgGap,
  parseFlashscoreSummaryScore,
  validateScoreVsStats,
} from './scoreValidator.ts';
import { evaluateDataReliability } from '../../src/ml/goalModel.ts';
import type { FootballMatch } from '../../src/types/analytics.ts';
import type { SourceConnectorStatus } from './types.ts';

test('parseFlashscoreFeed parses league, live score, and scheduled matches', () => {
  const sampleFeed =
    'SA÷1¬~ZA÷ENGLAND: Premier League¬ZEE÷abc¬~AA÷m12345¬AD÷1796056200¬AB÷2¬AE÷Arsenal¬AF÷Liverpool¬AG÷1¬AH÷1¬AO÷1796050000¬AC÷13¬~AA÷m67890¬AD÷1796066200¬AB÷1¬AE÷Inter¬AF÷Juventus¬AG÷0¬AH÷0¬';
  const events = parseFlashscoreFeed(sampleFeed);
  assert.equal(events.length, 2);
  assert.equal(events[0].league, 'ENGLAND: Premier League');
  assert.equal(events[0].homeName, 'Arsenal');
  assert.equal(events[0].awayName, 'Liverpool');
  assert.equal(events[0].status, 'live');
  assert.equal(events[0].homeGoals, 1);
  assert.equal(events[0].awayGoals, 1);
  assert.equal(events[1].status, 'prematch');
});

test('parseFlashscoreStats extracts possession, shots on target, corners, and xG', () => {
  const sampleStats =
    'SE÷Match¬~SF÷Top stats¬~SD÷12¬SG÷Ball possession¬SH÷58%¬SI÷42%¬~SG÷Expected goals (xG)¬SH÷1.74¬SI÷0.92¬~SG÷Shots on target¬SH÷6¬SI÷3¬~SG÷Corner kicks¬SH÷7¬SI÷4¬';
  const stats = parseFlashscoreStats(sampleStats);
  assert.equal(stats.possessionHome, 58);
  assert.equal(stats.xgHome, 1.74);
  assert.equal(stats.xgAway, 0.92);
  assert.equal(stats.shotsOnTargetHome, 6);
  assert.equal(stats.shotsOnTargetAway, 3);
  assert.equal(stats.cornersHome, 7);
});

test('parseFonbetPayload extracts football events and Total Over/Under lines', () => {
  const payload = {
    sports: [
      { id: 1, name: 'Футбол', kind: 'sport' },
      { id: 11935, name: 'Россия. Премьер-Лига', kind: 'segment', parentId: 1 },
    ],
    events: [
      {
        id: 101,
        level: 1,
        sportId: 11935,
        team1: 'Спартак',
        team2: 'Зенит',
        place: 'live',
        startTime: 1796056200,
      },
    ],
    eventMiscs: [{ id: 101, score1: 1, score2: 1, timerSeconds: 3600 }],
    customFactors: [
      {
        e: 101,
        factors: [
          { f: 930, v: 1.85, pt: '2.5' },
          { f: 931, v: 1.95, pt: '2.5' },
          { f: 1739, v: 3.1, pt: '3.5' },
          { f: 1791, v: 1.35, pt: '3.5' },
        ],
      },
    ],
  };

  const events = parseFonbetPayload(payload);
  assert.equal(events.length, 1);
  assert.equal(events[0].homeName, 'Спартак');
  assert.equal(events[0].status, 'live');
  assert.equal(events[0].minute, 60);
  assert.equal(events[0].totals.length, 2);
  assert.deepEqual(events[0].totals[0], { line: 2.5, overOdds: 1.85, underOdds: 1.95 });
});

test('parseBetboomPayload extracts Total markets', () => {
  const events = parseBetboomPayload({
    events: [
      {
        id: 'bb-1',
        leagueName: 'РПЛ',
        homeTeam: { name: 'Краснодар' },
        awayTeam: { name: 'ЦСКА' },
        isLive: false,
        markets: [
          {
            name: 'Тотал',
            outcomes: [
              { name: 'ТБ 2.5', line: 2.5, odds: 1.92 },
              { name: 'ТМ 2.5', line: 2.5, odds: 1.88 },
            ],
          },
        ],
      },
    ],
  });
  assert.equal(events.length, 1);
  assert.deepEqual(events[0].totals[0], { line: 2.5, overOdds: 1.92, underOdds: 1.88 });
});

test('parseOnexstavkaPayload extracts G=17 Total Over/Under markets', () => {
  const events = parseOnexstavkaPayload({
    Value: [
      {
        I: 999,
        L: 'Англия. Премьер-лига',
        O1: 'Арсенал',
        O2: 'Челси',
        E: [
          { G: 17, T: 9, P: 2.5, C: 1.75 },
          { G: 17, T: 10, P: 2.5, C: 2.08 },
        ],
      },
    ],
  });
  assert.equal(events.length, 1);
  assert.deepEqual(events[0].totals[0], { line: 2.5, overOdds: 1.75, underOdds: 2.08 });
});

test('normalizeTeamName and areTeamsMatching match Russian Fonbet names with English Flashscore names', () => {
  assert.equal(normalizeTeamName('ФК Арсенал'), 'arsenal');
  assert.equal(areTeamsMatching('Бавария', 'Боруссия Д', 'Bayern Munich', 'Borussia Dortmund'), true);
  assert.equal(areTeamsMatching('Интер', 'Ювентус', 'Inter Milan', 'Juventus'), true);
});

test('mergeExternalBookmakerEvents enriches matching games with BetBoom/1xStavka quotes and sets source online', () => {
  const baseMatches: FootballMatch[] = [
    {
      id: 'fonbet-1',
      league: 'Англия · Премьер-лига',
      kickoffTime: '22:00',
      status: 'prematch',
      weatherNote: 'Фонбет',
      dataOrigin: 'Фонбет',
      homeTeam: {
        name: 'Арсенал',
        shortName: 'АРС',
        xgFor90: 2.0,
        xgAgainst90: 0.9,
        goalsFor90: 2.0,
        goalsAgainst90: 0.9,
        shotsOnTarget90: 5.5,
        bigChances90: 2.5,
        ppda: 8.5,
        possessionAvg: 58,
        over25Rate: 65,
        formLast5: ['W', 'W', 'D', 'W', 'W'],
      },
      awayTeam: {
        name: 'Челси',
        shortName: 'ЧЕЛ',
        xgFor90: 1.7,
        xgAgainst90: 1.1,
        goalsFor90: 1.7,
        goalsAgainst90: 1.1,
        shotsOnTarget90: 4.8,
        bigChances90: 2.1,
        ppda: 9.8,
        possessionAvg: 55,
        over25Rate: 60,
        formLast5: ['W', 'D', 'W', 'L', 'W'],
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
        possessionHome: 53,
        redCardsHome: 0,
        redCardsAway: 0,
      },
      bookmakerLines: [{ line: 2.5, overOdds: 1.8, underOdds: 2.0 }],
      bookmakerQuotes: [{ sourceId: 'fonbet', sourceName: 'Фонбет', line: 2.5, overOdds: 1.8, underOdds: 2.0 }],
      trendHistory: [],
    },
  ];
  const baseSources: SourceConnectorStatus[] = [
    {
      id: '1xstavka',
      name: '1xСтавка',
      role: 'Линия коэффициентов ТБ/ТМ',
      status: 'blocked_waf',
      httpStatus: 403,
      latencyMs: 120,
      eventsCount: 0,
      lastSyncIso: '2026-11-30T11:00:00.000Z',
      endpointHost: '1xstavka.ru',
      note: 'blocked',
    },
  ];
  const importedEvents = parseOnexstavkaPayload({
    Value: [
      {
        I: 777,
        L: 'Англия. Премьер-лига',
        O1: 'Арсенал',
        O2: 'Челси',
        E: [
          { G: 17, T: 9, P: 2.5, C: 1.86 },
          { G: 17, T: 10, P: 2.5, C: 1.98 },
        ],
      },
    ],
  });

  const merged = mergeExternalBookmakerEvents(baseMatches, baseSources, {
    '1xstavka': {
      events: importedEvents,
      updatedAtIso: '2026-11-30T11:20:00.000Z',
      endpointHost: 'browser-json',
    },
  });

  assert.equal(merged.sources[0].status, 'online');
  assert.equal(merged.sources[0].eventsCount, 1);
  assert.equal(merged.matches[0].bookmakerQuotes?.length, 2);
  assert.equal(merged.matches[0].bookmakerQuotes?.[1].sourceName, '1xСтавка');
  assert.equal(merged.matches[0].bookmakerQuotes?.[1].overOdds, 1.86);
  assert.ok(merged.matches[0].dataOrigin?.includes('1xСтавка'));
});

test('parseFonbetPayload filters virtual/esports/stat leagues and handles notStarted/fin states', () => {
  const payload = {
    sports: [
      { id: 1, name: 'Футбол', kind: 'sport' },
      { id: 10, name: 'FC 27. H2H LIGA-1. 2x4 мин.', kind: 'segment', parentId: 1 },
      { id: 11, name: 'FC 26. ESportsBattle. La Liga. 2x4 мин.', kind: 'segment', parentId: 1 },
      { id: 12, name: 'ЮАР. Кубок. 1/32 финала', kind: 'segment', parentId: 1 },
    ],
    events: [
      { id: 1, level: 1, sportId: 10, kind: 1, team1: 'Нидерланды (FASTFURIOUS)', team2: 'Бразилия (ANTOHABEL17)', place: 'live' },
      { id: 2, level: 1, sportId: 11, kind: 1, team1: 'Барселона (BlackStar98)', team2: 'Атлетик Б (DaVa)', place: 'live' },
      { id: 3, level: 1, sportId: 12, kind: 400, team1: 'Магеси (углы)', team2: 'Хоуп (углы)', place: 'live' },
      { id: 4, level: 1, sportId: 12, kind: 1, team1: 'Бис', team2: 'Лестерфорд Сити', place: 'live' },
      { id: 5, level: 1, sportId: 12, kind: 1, team1: 'Магеси', team2: 'Хоуп', place: 'live' },
    ],
    eventMiscs: [
      { id: 4, score1: 0, score2: 0, comment: 'Матч не начался', st1: 'notStarted' },
      { id: 5, score1: 1, score2: 0, comment: 'ИТОГ (1-0)', fin: true },
    ],
    customFactors: [
      { e: 1, factors: [{ f: 930, v: 1.8, pt: '2.5' }, { f: 931, v: 1.9, pt: '2.5' }] },
      { e: 2, factors: [{ f: 930, v: 1.8, pt: '2.5' }, { f: 931, v: 1.9, pt: '2.5' }] },
      { e: 3, factors: [{ f: 930, v: 1.8, pt: '8.5' }, { f: 931, v: 1.9, pt: '8.5' }] },
      { e: 4, factors: [{ f: 930, v: 1.85, pt: '2.5' }, { f: 931, v: 1.95, pt: '2.5' }] },
      { e: 5, factors: [{ f: 930, v: 1.85, pt: '2.5' }, { f: 931, v: 1.95, pt: '2.5' }] },
    ],
  };

  const events = parseFonbetPayload(payload);
  assert.equal(events.length, 1);
  assert.equal(events[0].homeName, 'Бис');
  assert.equal(events[0].status, 'prematch');
  assert.equal(events[0].minute, 0);
});

test('parseFlashscoreFeed returns 45 minutes during half-time break (AC=38)', () => {
  const halfTimeEpoch = Math.floor(Date.now() / 1000) - 700;
  const sampleFeed = `SA÷1¬~ZA÷ALBANIA: First Division¬~AA÷ht123¬AD÷${halfTimeEpoch - 3000}¬AB÷2¬AE÷Kukesi¬AF÷Iliria¬AG÷0¬AH÷1¬AO÷${halfTimeEpoch}¬AC÷38¬BX÷-1¬`;
  const events = parseFlashscoreFeed(sampleFeed);
  assert.equal(events.length, 1);
  assert.equal(events[0].minute, 45);
  assert.equal(events[0].homeGoals, 0);
  assert.equal(events[0].awayGoals, 1);
});

test('areTeamsMatching blocks false prefix/category collisions while matching cross-script teams', () => {
  assert.equal(areTeamsMatching('Славен Белупо', 'Хайдук Сплит', 'Slavonija Pozega', 'Hajduk Split'), false);
  assert.equal(areTeamsMatching('Сантос СП', 'Ботафого РЖ', 'Santos U20 W', 'Botafogo U20 W'), false);
  assert.equal(areTeamsMatching('Персебая Сурабая', 'Персиб Бандунг', 'Persita', 'Persiraja Aceh'), false);
  assert.equal(areTeamsMatching('Оранж Спорт ФСИ', 'Мустакбал Спорт', 'Rayon Sport', 'Mukura Victory Sports'), false);

  assert.equal(areTeamsMatching('НЕК', 'Уганда Полис', 'NEC FC', 'Police'), true);
  assert.equal(areTeamsMatching('Словен Рума', 'Црвена Звезда', 'Sloven Ruma', 'Crvena zvezda'), true);
});

test('validateScoreVsStats detects mathematically impossible score vs accumulated xG and shots', () => {
  // 5:0 with total xG = 0.50 -> mathematically impossible
  const extreme = validateScoreVsStats({
    status: 'live',
    minute: 62,
    homeGoals: 5,
    awayGoals: 0,
    homeXG: 0.35,
    awayXG: 0.15,
    homeShotsOnTarget: 6,
    awayShotsOnTarget: 1,
    hasRealXGStats: true,
    hasRealShotsStats: true,
  });
  assert.equal(extreme.isAnomalous, true);
  assert.equal(extreme.severity, 'critical');
  assert.ok(extreme.pValue < 0.001);

  // Normal variance: 2:1 with total xG = 1.85 -> valid
  const normal = validateScoreVsStats({
    status: 'live',
    minute: 62,
    homeGoals: 2,
    awayGoals: 1,
    homeXG: 1.15,
    awayXG: 0.70,
    homeShotsOnTarget: 5,
    awayShotsOnTarget: 3,
    hasRealXGStats: true,
    hasRealShotsStats: true,
  });
  assert.equal(normal.isAnomalous, false);
  assert.equal(normal.severity, 'none');

  // Impossible shots mismatch on real Flashscore telemetry (4 goals on 1 shot on target)
  const badShots = validateScoreVsStats({
    status: 'live',
    minute: 40,
    homeGoals: 4,
    awayGoals: 0,
    homeXG: 2.1,
    awayXG: 0.4,
    homeShotsOnTarget: 1,
    awayShotsOnTarget: 2,
    hasRealXGStats: true,
    hasRealShotsStats: true,
  });
  assert.equal(badShots.isAnomalous, true);
});

test('parseFlashscoreSummaryScore parses period goals and excludes penalty shootouts', () => {
  const rawSummary =
    'AC÷1st Half¬IG÷1¬IH÷0¬~III÷a1¬IA÷1¬IB÷14\'¬IK÷Goal¬~AC÷2nd Half¬IG÷0¬IH÷1¬~III÷a2¬IA÷2¬IB÷78\'¬IK÷Goal¬~AC÷Penalties¬IG÷4¬IH÷3¬';
  const parsed = parseFlashscoreSummaryScore(rawSummary);
  assert.ok(parsed);
  assert.equal(parsed.homeGoals, 1);
  assert.equal(parsed.awayGoals, 1);
});

test('reconcileWithAlternativeData corrects anomalous 5:0 score from alternative source and penalizes unconfirmed anomalies', () => {
  const anomalousMatch: FootballMatch = {
    id: 'fonbet-999',
    league: 'Тестовая лига',
    kickoffTime: 'Live 55′',
    status: 'live',
    weatherNote: 'Фонбет',
    dataOrigin: 'Фонбет',
    flashscoreId: 'abc12345',
    homeTeam: {
      name: 'Лачи',
      shortName: 'ЛАЧ',
      xgFor90: 1.4,
      xgAgainst90: 1.1,
      goalsFor90: 1.4,
      goalsAgainst90: 1.1,
      shotsOnTarget90: 4.5,
      bigChances90: 1.8,
      ppda: 10.5,
      possessionAvg: 52,
      over25Rate: 52,
      formLast5: ['W', 'D', 'W', 'L', 'D'],
    },
    awayTeam: {
      name: 'Динамо Тирана',
      shortName: 'ДИН',
      xgFor90: 1.2,
      xgAgainst90: 1.3,
      goalsFor90: 1.2,
      goalsAgainst90: 1.3,
      shotsOnTarget90: 4.0,
      bigChances90: 1.5,
      ppda: 11.0,
      possessionAvg: 48,
      over25Rate: 50,
      formLast5: ['D', 'L', 'W', 'D', 'L'],
    },
    live: {
      minute: 55,
      homeGoals: 5,
      awayGoals: 0,
      homeXG: 0.35,
      awayXG: 0.15,
      homeShotsOnTarget: 2,
      awayShotsOnTarget: 1,
      homeDangerousAttacks: 24,
      awayDangerousAttacks: 18,
      homeCorners: 3,
      awayCorners: 2,
      possessionHome: 53,
      redCardsHome: 0,
      redCardsAway: 0,
    },
    bookmakerLines: [{ line: 2.5, overOdds: 1.9, underOdds: 1.9 }],
    trendHistory: [],
    scoreValidation: {
      status: 'anomaly_flagged',
      pValue: 0.00017,
      checkedSources: ['Фонбет'],
      reason: 'Счёт 5:0 маловероятен при xG 0.50',
      checkedAtIso: '2026-12-02T13:00:00.000Z',
      recheckTriggered: false,
    },
  };

  // Case 1: Alternative Flashscore Summary proves actual score is 1:0
  const corrected = reconcileWithAlternativeData(anomalousMatch, {
    summaryScore: { homeGoals: 1, awayGoals: 0, goalCount: 1 },
    freshStats: { xgHome: 0.85, xgAway: 0.32, shotsOnTargetHome: 3, shotsOnTargetAway: 2 },
  });
  assert.equal(corrected.live.homeGoals, 1);
  assert.equal(corrected.live.awayGoals, 0);
  assert.equal(corrected.scoreValidation?.status, 'rechecked_corrected');
  assert.equal(corrected.scoreValidation?.originalScore, '5:0');
  assert.equal(corrected.scoreValidation?.recheckTriggered, true);

  // Case 2: Alternative sources unreachable -> stays anomaly_flagged with lowered dataReliability
  const unresolved = reconcileWithAlternativeData(anomalousMatch, {});
  assert.equal(unresolved.scoreValidation?.status, 'anomaly_flagged');
  assert.equal(unresolved.scoreValidation?.recheckTriggered, true);
  assert.ok(evaluateDataReliability(unresolved) < evaluateDataReliability(corrected));
});

test('computeXgGap quantifies goal-vs-xG divergence and severity cleanly', () => {
  const anomaly = computeXgGap({
    homeGoals: 5,
    awayGoals: 0,
    homeXG: 0.35,
    awayXG: 0.15,
    scoreValidationStatus: 'anomaly_flagged',
  });
  assert.equal(anomaly.actualGoals, 5);
  assert.equal(anomaly.expectedXG, 0.5);
  assert.equal(anomaly.gap, 4.5);
  assert.equal(anomaly.direction, 'over');
  assert.equal(anomaly.severity, 'anomalous');
  assert.equal(anomaly.halfBarPct, 50);

  const underperforming = computeXgGap({
    homeGoals: 0,
    awayGoals: 0,
    homeXG: 1.55,
    awayXG: 0.95,
  });
  assert.equal(underperforming.gap, -2.5);
  assert.equal(underperforming.direction, 'under');
  assert.equal(underperforming.severity, 'elevated');

  const normal = computeXgGap({
    homeGoals: 1,
    awayGoals: 1,
    homeXG: 0.95,
    awayXG: 0.80,
  });
  assert.equal(normal.gap, 0.25);
  assert.equal(normal.severity, 'normal');
});

test('compareXgGapWithLeagueBaseline benchmarks xG-gap against league history and highlights critical outliers', () => {
  const bundesliga = getLeagueHistoricalXgGap('Германия · Бундеслига');
  const serieA = getLeagueHistoricalXgGap('Италия · Серия A');
  const jordanPl = getLeagueHistoricalXgGap('Иордания. Премьер-Лига');
  assert.equal(bundesliga.leagueKey, 'bundesliga');
  assert.equal(serieA.leagueKey, 'seriea');
  assert.equal(jordanPl.leagueKey, 'global_avg');
  assert.equal(jordanPl.leagueLabel, 'Иордания. Премьер-Лига');
  assert.ok(bundesliga.historicalMeanFull > serieA.historicalMeanFull);

  // Critical positive spike relative to Serie A minute-scaled baseline (3:0 at 0.65 xG on 45')
  const criticalSpike = compareXgGapWithLeagueBaseline({
    league: 'Италия · Серия A',
    status: 'live',
    minute: 45,
    homeGoals: 3,
    awayGoals: 0,
    homeXG: 0.45,
    awayXG: 0.20,
  });
  assert.equal(criticalSpike.isCriticallyAnomalous, true);
  assert.equal(criticalSpike.anomalyLevel, 'critical');
  assert.ok(criticalSpike.zScore >= 3.0);
  assert.ok(criticalSpike.deviationFromLeagueMean > 2.0);

  // Moderate negative xG underperformance (0:0 at 2.50 xG) remains elevated, not critical red alert
  const underperf = compareXgGapWithLeagueBaseline({
    league: 'Англия · Премьер-лига',
    status: 'live',
    minute: 65,
    homeGoals: 0,
    awayGoals: 0,
    homeXG: 1.55,
    awayXG: 0.95,
  });
  assert.equal(underperf.isCriticallyAnomalous, false);
  assert.equal(underperf.anomalyLevel, 'elevated');

  // Normal live scoreline stays normal
  const normalMatch = compareXgGapWithLeagueBaseline({
    league: 'Германия · Бундеслига',
    status: 'live',
    minute: 60,
    homeGoals: 1,
    awayGoals: 1,
    homeXG: 1.05,
    awayXG: 0.92,
  });
  assert.equal(normalMatch.isCriticallyAnomalous, false);
  assert.equal(normalMatch.anomalyLevel, 'normal');
});




