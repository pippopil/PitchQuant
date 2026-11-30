import { fetchFlashscoreFeed, fetchFlashscoreMatchStats } from './flashscore.ts';
import { fetchFonbetEvents } from './fonbet.ts';
import { fetchBetboomEvents } from './betboom.ts';
import { fetchOnexstavkaEvents } from './onexstavka.ts';
import type {
  ParsedLiveStats,
  ParsedMatchEvent,
  ParsedTotalLine,
  SourceConnectorStatus,
} from './types.ts';
import type {
  BookmakerOddsQuote,
  FootballMatch,
  TeamStats,
  TrendPoint,
} from '../../src/types/analytics.ts';

const CACHE_TTL_MS = 20_000;

interface CachedFeedSnapshot {
  fetchedAtMs: number;
  fetchedAtIso: string;
  sources: SourceConnectorStatus[];
  matches: FootballMatch[];
}

let cachedSnapshot: CachedFeedSnapshot | null = null;

const CYR_TO_LAT: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z',
  и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r',
  с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch',
  ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
};

const TEAM_ALIASES: Record<string, string> = {
  бавария: 'bayern',
  боруссия: 'borussia',
  арсенал: 'arsenal',
  ливерпуль: 'liverpool',
  челси: 'chelsea',
  манчестер: 'manchester',
  спартак: 'spartak',
  зенит: 'zenit',
  краснодар: 'krasnodar',
  локомотив: 'lokomotiv',
  динамо: 'dinamo',
  цска: 'cska',
  факел: 'fakel',
  реал: 'real',
  барселона: 'barcelona',
  атлетико: 'atletico',
  севилья: 'sevilla',
  интер: 'inter',
  ювентус: 'juventus',
  милан: 'milan',
  наполи: 'napoli',
  аталанта: 'atalanta',
  лечче: 'lecce',
  псж: 'psg',
  монако: 'monaco',
  шахтер: 'shakhtar',
  бенфика: 'benfica',
  порту: 'porto',
  аякс: 'ajax',
};

export function transliterateToLat(input: string): string {
  let out = '';
  for (const ch of input.toLowerCase()) {
    out += CYR_TO_LAT[ch] ?? ch;
  }
  return out;
}

export function normalizeTeamName(name: string): string {
  const cleaned = name
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/(^|\s)(fc|fk|sc|cf|ac|as|ss|cd|ud|sd|rc|фк|ск|мфк)(?=\s|$)/gi, ' ')
    .replace(/[^a-zа-яё0-9\s]/gi, ' ')
    .trim();

  const tokens = cleaned
    .split(/\s+/)
    .filter((t) => t.length > 1)
    .map((t) => TEAM_ALIASES[t] ?? transliterateToLat(t));

  return tokens.join(' ');
}

export function areTeamsMatching(
  homeA: string,
  awayA: string,
  homeB: string,
  awayB: string
): boolean {
  const h1 = normalizeTeamName(homeA);
  const a1 = normalizeTeamName(awayA);
  const h2 = normalizeTeamName(homeB);
  const a2 = normalizeTeamName(awayB);
  if (!h1 || !a1 || !h2 || !a2) return false;

  const tokenMatch = (s1: string, s2: string) => {
    if (s1 === s2 || s1.includes(s2) || s2.includes(s1)) return true;
    const t1 = s1.split(' ');
    const t2 = s2.split(' ');
    return t1.some((w) => w.length >= 4 && t2.some((v) => v.startsWith(w.slice(0, 4)) || w.startsWith(v.slice(0, 4))));
  };

  return tokenMatch(h1, h2) && tokenMatch(a1, a2);
}

function leaguePriorityScore(league: string, status: string): number {
  const l = league.toLowerCase();
  let score = status === 'live' ? 50 : 0;
  if (
    l.includes('премьер') ||
    l.includes('бундеслиг') ||
    l.includes('серия а') ||
    l.includes('примера') ||
    l.includes('ла лига') ||
    l.includes('лига 1') ||
    l.includes('лига чемпион') ||
    l.includes('лига европ') ||
    l.includes('premier league') ||
    l.includes('bundesliga') ||
    l.includes('serie a') ||
    l.includes('la liga') ||
    l.includes('ligue 1')
  ) {
    score += 100;
  } else if (
    l.includes('россия') ||
    l.includes('испания') ||
    l.includes('италия') ||
    l.includes('германия') ||
    l.includes('англия') ||
    l.includes('франция') ||
    l.includes('турция') ||
    l.includes('нидерланд') ||
    l.includes('португал')
  ) {
    score += 40;
  }
  return score;
}

function deriveTeamStatsFromLine(
  name: string,
  totals: ParsedTotalLine[],
  isHome: boolean,
  stats?: ParsedLiveStats
): TeamStats {
  const line25 = totals.find((t) => Math.abs(t.line - 2.5) < 0.05);
  const refLine = line25 ?? totals[0];
  const rawImplied = refLine ? 1 / refLine.overOdds : 0.54;
  const lineOffset = refLine ? (refLine.line - 2.5) * 0.22 : 0;
  const impliedOver25 = Math.min(0.92, Math.max(0.24, rawImplied + lineOffset));
  // Convert implied Over probability into balanced expected goals baseline
  const baseMatchXG = 1.65 + impliedOver25 * 2.15;
  const share = isHome ? 0.53 : 0.47;
  const xgFor = Number((baseMatchXG * share).toFixed(2));
  const xgAgainst = Number((baseMatchXG * (1 - share)).toFixed(2));

  const cleanShort = name
    .replace(/[^A-Za-zА-Яа-яЁё0-9]/g, '')
    .slice(0, 3)
    .toUpperCase() || 'TM';

  return {
    name,
    shortName: cleanShort,
    xgFor90: xgFor,
    xgAgainst90: xgAgainst,
    goalsFor90: xgFor,
    goalsAgainst90: xgAgainst,
    shotsOnTarget90: stats
      ? isHome
        ? Math.max(3.2, stats.shotsOnTargetHome ?? 4.6)
        : Math.max(3.0, stats.shotsOnTargetAway ?? 4.2)
      : isHome
        ? 4.8
        : 4.3,
    bigChances90: Number((xgFor * 1.35).toFixed(1)),
    ppda: Number((12.2 - impliedOver25 * 3.8).toFixed(1)),
    possessionAvg: stats?.possessionHome
      ? isHome
        ? stats.possessionHome
        : 100 - stats.possessionHome
      : isHome
        ? 53
        : 47,
    over25Rate: Math.round(impliedOver25 * 100),
    formLast5: impliedOver25 > 0.55 ? ['W', 'W', 'D', 'W', 'L'] : ['D', 'W', 'D', 'L', 'W'],
  };
}

function buildTrendHistory(
  status: 'live' | 'prematch' | 'finished',
  minute: number,
  homeGoals: number,
  awayGoals: number,
  totals: ParsedTotalLine[],
  liveXGTotal: number
): TrendPoint[] {
  const line25 = totals.find((t) => Math.abs(t.line - 2.5) < 0.05);
  const implied25 = line25 ? Number(((1 / line25.overOdds) * 100).toFixed(1)) : 52;

  if (status === 'prematch' || minute <= 0) {
    return [
      {
        minute: 0,
        modelOver25Prob: implied25,
        marketOver25Implied: implied25,
        cumulativeXG: 0,
        tempoIndex: 52,
      },
    ];
  }

  const steps = [
    Math.max(5, Math.round(minute * 0.25)),
    Math.max(10, Math.round(minute * 0.55)),
    Math.max(15, Math.round(minute * 0.8)),
    minute,
  ];

  const uniqueSteps = Array.from(new Set(steps)).sort((a, b) => a - b);
  return uniqueSteps.map((m, idx) => {
    const ratio = (idx + 1) / uniqueSteps.length;
    const xgAtStep = Number((liveXGTotal * ratio).toFixed(2));
    const goalLift = homeGoals + awayGoals > 0 && idx === uniqueSteps.length - 1 ? 4 : 0;
    const prob = Math.min(99, Math.max(5, Number((implied25 + goalLift).toFixed(1))));
    return {
      minute: m,
      modelOver25Prob: prob,
      marketOver25Implied: implied25,
      cumulativeXG: xgAtStep,
      tempoIndex: Math.min(95, Math.round(45 + (xgAtStep / Math.max(1, m)) * 90 * 14)),
    };
  });
}

function formatKickoff(epochSec: number): string {
  if (!epochSec) return 'Сегодня';
  const d = new Date(epochSec * 1000);
  return d.toLocaleTimeString('ru-RU', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Europe/Moscow',
  });
}

function toFootballMatch(
  primary: ParsedMatchEvent,
  fsMatch: ParsedMatchEvent | undefined,
  quotes: BookmakerOddsQuote[]
): FootballMatch {
  const stats = fsMatch?.stats;
  const isLive = primary.status === 'live';
  const minute = primary.minute || fsMatch?.minute || 0;
  const homeGoals = isLive ? Math.max(primary.homeGoals, fsMatch?.homeGoals ?? 0) : 0;
  const awayGoals = isLive ? Math.max(primary.awayGoals, fsMatch?.awayGoals ?? 0) : 0;

  const homeTeam = deriveTeamStatsFromLine(primary.homeName, primary.totals, true, stats);
  const awayTeam = deriveTeamStatsFromLine(primary.awayName, primary.totals, false, stats);

  // Use real Flashscore xG/shots if parsed, otherwise estimate live xG from elapsed minute + goals + shots
  const homeShots = stats?.shotsOnTargetHome ?? (isLive ? Math.max(homeGoals, Math.round((minute / 90) * 4.5)) : 0);
  const awayShots = stats?.shotsOnTargetAway ?? (isLive ? Math.max(awayGoals, Math.round((minute / 90) * 3.8)) : 0);
  const estHomeXG = stats?.xgHome ?? (isLive ? Number(((homeTeam.xgFor90 * minute) / 90 + homeGoals * 0.25).toFixed(2)) : 0);
  const estAwayXG = stats?.xgAway ?? (isLive ? Number(((awayTeam.xgFor90 * minute) / 90 + awayGoals * 0.25).toFixed(2)) : 0);

  const origins = Array.from(
    new Set([
      primary.source === 'fonbet' ? 'Фонбет' : primary.source,
      ...(fsMatch ? ['Flashscore'] : []),
      ...quotes.map((q) => q.sourceName),
    ])
  ).join(' + ');

  return {
    id: `${primary.source}-${primary.externalId}`,
    league: primary.league,
    kickoffTime: isLive ? `Live ${minute}′` : formatKickoff(primary.startTimeEpochSec),
    status: primary.status,
    homeTeam,
    awayTeam,
    live: {
      minute,
      homeGoals,
      awayGoals,
      homeXG: estHomeXG,
      awayXG: estAwayXG,
      homeShotsOnTarget: homeShots,
      awayShotsOnTarget: awayShots,
      homeDangerousAttacks:
        stats?.dangerousAttacksHome ?? (isLive ? Math.round(minute * 0.65) : 0),
      awayDangerousAttacks:
        stats?.dangerousAttacksAway ?? (isLive ? Math.round(minute * 0.54) : 0),
      homeCorners: stats?.cornersHome ?? (isLive ? Math.round((minute / 90) * 5) : 0),
      awayCorners: stats?.cornersAway ?? (isLive ? Math.round((minute / 90) * 4) : 0),
      possessionHome: stats?.possessionHome ?? 52,
      redCardsHome: 0,
      redCardsAway: 0,
    },
    bookmakerLines:
      primary.totals.length > 0
        ? primary.totals
        : [
            { line: 1.5, overOdds: 1.28, underOdds: 3.6 },
            { line: 2.5, overOdds: 1.88, underOdds: 1.94 },
            { line: 3.5, overOdds: 3.15, underOdds: 1.35 },
          ],
    trendHistory: buildTrendHistory(
      primary.status,
      minute,
      homeGoals,
      awayGoals,
      primary.totals,
      estHomeXG + estAwayXG
    ),
    weatherNote: origins,
    flashscoreId: fsMatch?.externalId,
    dataOrigin: origins,
    bookmakerQuotes: quotes,
  };
}

export async function getAggregatedMatches(
  forceRefresh = false
): Promise<CachedFeedSnapshot> {
  if (
    !forceRefresh &&
    cachedSnapshot &&
    Date.now() - cachedSnapshot.fetchedAtMs < CACHE_TTL_MS
  ) {
    return cachedSnapshot;
  }

  const [fsRes, fonbetRes, betboomRes, onexRes] = await Promise.all([
    fetchFlashscoreFeed(),
    fetchFonbetEvents(),
    fetchBetboomEvents(),
    fetchOnexstavkaEvents(),
  ]);

  const sources: SourceConnectorStatus[] = [
    fsRes.status,
    fonbetRes.status,
    betboomRes.status,
    onexRes.status,
  ];

  // Combine bookmaker lines prioritizing Fonbet (primary live Russian feed)
  const bookieEvents = [
    ...fonbetRes.events,
    ...betboomRes.events,
    ...onexRes.events,
  ];

  // Sort by league importance & live status
  const rankedFonbet = [...fonbetRes.events]
    .sort(
      (a, b) =>
        leaguePriorityScore(b.league, b.status) -
        leaguePriorityScore(a.league, a.status)
    )
    .slice(0, 32);

  // Match against Flashscore events and secondary bookmakers
  const matchedPairs = rankedFonbet.map((ev) => {
    const fsMatch = fsRes.events.find((fsEv) =>
      areTeamsMatching(ev.homeName, ev.awayName, fsEv.homeName, fsEv.awayName)
    );
    const quotes: BookmakerOddsQuote[] = [];
    const mainLine = ev.totals.find((t) => Math.abs(t.line - 2.5) < 0.05) ?? ev.totals[0];
    if (mainLine) {
      quotes.push({
        sourceId: 'fonbet',
        sourceName: 'Фонбет',
        line: mainLine.line,
        overOdds: mainLine.overOdds,
        underOdds: mainLine.underOdds,
      });
    }

    for (const alt of bookieEvents) {
      if (alt.source === 'fonbet') continue;
      if (areTeamsMatching(ev.homeName, ev.awayName, alt.homeName, alt.awayName)) {
        const altLine =
          alt.totals.find((t) => Math.abs(t.line - (mainLine?.line ?? 2.5)) < 0.05) ??
          alt.totals[0];
        if (altLine && (alt.source === 'betboom' || alt.source === '1xstavka')) {
          quotes.push({
            sourceId: alt.source,
            sourceName: alt.source === 'betboom' ? 'BetBoom' : '1xСтавка',
            line: altLine.line,
            overOdds: altLine.overOdds,
            underOdds: altLine.underOdds,
          });
        }
      }
    }

    return { ev, fsMatch, quotes };
  });

  // Fetch real live match statistics from Flashscore for up to 6 live matched events
  const liveWithFs = matchedPairs
    .filter((p) => p.ev.status === 'live' && p.fsMatch)
    .slice(0, 6);

  await Promise.all(
    liveWithFs.map(async (pair) => {
      if (!pair.fsMatch) return;
      const stats = await fetchFlashscoreMatchStats(pair.fsMatch.externalId);
      if (stats) {
        pair.fsMatch.stats = stats;
      }
    })
  );

  // Also include top Flashscore-only live matches if Fonbet returned very few
  const matches: FootballMatch[] = matchedPairs.map((p) =>
    toFootballMatch(p.ev, p.fsMatch, p.quotes)
  );

  if (matches.length < 6 && fsRes.events.length > 0) {
    const extraFs = fsRes.events
      .filter(
        (fsEv) =>
          !matches.some((m) =>
            areTeamsMatching(m.homeTeam.name, m.awayTeam.name, fsEv.homeName, fsEv.awayName)
          )
      )
      .slice(0, 8 - matches.length);
    for (const fsEv of extraFs) {
      matches.push(toFootballMatch(fsEv, fsEv, []));
    }
  }

  const snapshot: CachedFeedSnapshot = {
    fetchedAtMs: Date.now(),
    fetchedAtIso: new Date().toISOString(),
    sources,
    matches,
  };

  if (matches.length > 0) {
    cachedSnapshot = snapshot;
  }

  return snapshot;
}

export interface ImportedFeedBundle {
  betboom?: {
    events: ParsedMatchEvent[];
    updatedAtIso: string;
    endpointHost: string;
  };
  '1xstavka'?: {
    events: ParsedMatchEvent[];
    updatedAtIso: string;
    endpointHost: string;
  };
}

/**
 * Purely merges browser-imported or custom-relay BetBoom / 1xStavka events into matches & source statuses.
 */
export function mergeExternalBookmakerEvents(
  baseMatches: FootballMatch[],
  baseSources: SourceConnectorStatus[],
  imported: ImportedFeedBundle
): { matches: FootballMatch[]; sources: SourceConnectorStatus[] } {
  const extraEvents: ParsedMatchEvent[] = [
    ...(imported.betboom?.events ?? []),
    ...(imported['1xstavka']?.events ?? []),
  ];

  if (extraEvents.length === 0) {
    return { matches: baseMatches, sources: baseSources };
  }

  const matchedExternalIds = new Set<string>();

  const mergedMatches = baseMatches.map((m) => {
    const existingQuotes = (m.bookmakerQuotes ?? []).filter(
      (q) => q.sourceId !== 'betboom' && q.sourceId !== '1xstavka'
    );
    const addedQuotes: BookmakerOddsQuote[] = [];
    const originParts = new Set((m.dataOrigin ?? m.weatherNote).split(' + ').filter(Boolean));

    for (const ev of extraEvents) {
      if (ev.source !== 'betboom' && ev.source !== '1xstavka') continue;
      if (ev.totals.length === 0) continue;
      if (!areTeamsMatching(m.homeTeam.name, m.awayTeam.name, ev.homeName, ev.awayName)) continue;

      matchedExternalIds.add(`${ev.source}:${ev.externalId}`);
      const refLine = m.bookmakerLines.find((b) => Math.abs(b.line - 2.5) < 0.05)?.line ?? 2.5;
      const altLine =
        ev.totals.find((t) => Math.abs(t.line - refLine) < 0.05) ?? ev.totals[0];
      if (!altLine) continue;

      const sourceName = ev.source === 'betboom' ? 'BetBoom' : '1xСтавка';
      originParts.add(sourceName);
      if (!addedQuotes.some((q) => q.sourceId === ev.source)) {
        addedQuotes.push({
          sourceId: ev.source,
          sourceName,
          line: altLine.line,
          overOdds: altLine.overOdds,
          underOdds: altLine.underOdds,
        });
      }
    }

    if (addedQuotes.length === 0) return m;
    return {
      ...m,
      dataOrigin: Array.from(originParts).join(' + '),
      bookmakerQuotes: [...existingQuotes, ...addedQuotes],
    };
  });

  // Add top unmatched events from imported BetBoom / 1xStavka feeds (up to 6 extras)
  const unmatchedExtras = extraEvents
    .filter(
      (ev) =>
        (ev.source === 'betboom' || ev.source === '1xstavka') &&
        ev.totals.length > 0 &&
        !matchedExternalIds.has(`${ev.source}:${ev.externalId}`)
    )
    .slice(0, 6)
    .map((ev) => {
      const mainLine = ev.totals.find((t) => Math.abs(t.line - 2.5) < 0.05) ?? ev.totals[0];
      const sourceName = ev.source === 'betboom' ? 'BetBoom' : '1xСтавка';
      const quotes: BookmakerOddsQuote[] = mainLine
        ? [
            {
              sourceId: ev.source as 'betboom' | '1xstavka',
              sourceName,
              line: mainLine.line,
              overOdds: mainLine.overOdds,
              underOdds: mainLine.underOdds,
            },
          ]
        : [];
      return toFootballMatch(ev, undefined, quotes);
    });

  const allMatches = [...mergedMatches, ...unmatchedExtras];

  const mergedSources = baseSources.map((src) => {
    if (src.id !== 'betboom' && src.id !== '1xstavka') return src;
    const bundle = imported[src.id];
    if (!bundle || bundle.events.length === 0) return src;
    return {
      ...src,
      status: 'online' as const,
      httpStatus: 200,
      eventsCount: bundle.events.length,
      lastSyncIso: bundle.updatedAtIso,
      endpointHost: bundle.endpointHost,
      note: `Подключён вручную · ${bundle.events.length} матчей (тоталы синхронизированы)`,
    };
  });

  return { matches: allMatches, sources: mergedSources };
}

