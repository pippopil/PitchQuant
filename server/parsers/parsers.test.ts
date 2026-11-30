import test from 'node:test';
import assert from 'node:assert/strict';
import { parseFlashscoreFeed, parseFlashscoreStats } from './flashscore.ts';
import { parseFonbetPayload } from './fonbet.ts';
import { parseBetboomPayload } from './betboom.ts';
import { parseOnexstavkaPayload } from './onexstavka.ts';
import { areTeamsMatching, mergeExternalBookmakerEvents, normalizeTeamName } from './aggregator.ts';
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
