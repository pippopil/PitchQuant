import type { ParsedMatchEvent, ParsedTotalLine, ParserFetchResult } from './types.ts';

const DEFAULT_FONBET_URL =
  'https://line01w.bk6bba-resources.com/events/list?lang=ru&scopeMarket=1600';

// Verified Fonbet match total factor ID pairs: [overFactorId, underFactorId]
const FONBET_TOTAL_PAIRS: Array<[number, number]> = [
  [930, 931],
  [1696, 1697],
  [1727, 1728],
  [1730, 1731],
  [1733, 1734],
  [1736, 1737],
  [1739, 1791],
  [1796, 1797],
  [1802, 1803],
];

interface FonbetSport {
  id: number;
  name?: string;
  kind?: string;
  parentId?: number;
}

interface FonbetEvent {
  id: number;
  level?: number;
  sportId: number;
  team1?: string;
  team2?: string;
  startTime?: number;
  place?: string;
  priority?: number;
}

interface FonbetMisc {
  id: number;
  score1?: number;
  score2?: number;
  timerSeconds?: number;
  timerDirection?: number;
  timerUpdateTimestampMsec?: number;
}

interface FonbetFactor {
  f: number;
  v: number;
  p?: number;
  pt?: string;
}

interface FonbetCustomFactors {
  e: number;
  factors: FonbetFactor[];
}

export interface FonbetRawPayload {
  sports?: FonbetSport[];
  events?: FonbetEvent[];
  eventMiscs?: FonbetMisc[];
  customFactors?: FonbetCustomFactors[];
}

function extractTotalLines(factors: FonbetFactor[]): ParsedTotalLine[] {
  const byFactorId = new Map<number, FonbetFactor>();
  for (const fac of factors) {
    byFactorId.set(fac.f, fac);
  }

  const lineMap = new Map<number, ParsedTotalLine>();

  for (const [overId, underId] of FONBET_TOTAL_PAIRS) {
    const overFac = byFactorId.get(overId);
    const underFac = byFactorId.get(underId);
    if (!overFac || !underFac) continue;

    const ptStr = overFac.pt ?? underFac.pt;
    if (!ptStr || ptStr.startsWith('+') || ptStr.startsWith('-')) continue;
    const lineNum = Number.parseFloat(ptStr);
    if (!Number.isFinite(lineNum) || lineNum < 0.5 || lineNum > 5.5) continue;
    // Focus on standard half-goal lines (0.5, 1.5, 2.5, 3.5, 4.5)
    if (Math.abs((lineNum * 10) % 10 - 5) > 0.01) continue;

    if (overFac.v > 1.01 && underFac.v > 1.01) {
      lineMap.set(lineNum, {
        line: lineNum,
        overOdds: overFac.v,
        underOdds: underFac.v,
      });
    }
  }

  return Array.from(lineMap.values()).sort((a, b) => a.line - b.line);
}

/**
 * Parses Fonbet events/list JSON response into normalized football events with Total odds.
 */
export function parseFonbetPayload(data: FonbetRawPayload): ParsedMatchEvent[] {
  const sportsList = data.sports ?? [];
  const leagueNames = new Map<number, string>();
  for (const sp of sportsList) {
    if (sp.parentId === 1 && sp.name) {
      leagueNames.set(sp.id, sp.name);
    }
  }

  const miscMap = new Map<number, FonbetMisc>();
  for (const m of data.eventMiscs ?? []) {
    miscMap.set(m.id, m);
  }

  const factorMap = new Map<number, FonbetFactor[]>();
  for (const cf of data.customFactors ?? []) {
    factorMap.set(cf.e, cf.factors);
  }

  const parsed: ParsedMatchEvent[] = [];

  for (const ev of data.events ?? []) {
    if (ev.level !== 1) continue;
    const league = leagueNames.get(ev.sportId);
    if (!league) continue;
    if (!ev.team1 || !ev.team2) continue;

    // Exclude cyber/esports or virtual leagues from football statistical modeling
    const leagueLower = league.toLowerCase();
    if (
      leagueLower.includes('кибер') ||
      leagueLower.includes('esports') ||
      leagueLower.includes('fifa') ||
      leagueLower.includes('fc 24') ||
      leagueLower.includes('fc 25')
    ) {
      continue;
    }

    const factors = factorMap.get(ev.id) ?? [];
    const totals = extractTotalLines(factors);
    if (totals.length === 0) continue;

    const misc = miscMap.get(ev.id);
    const isLive = ev.place === 'live';

    let minute = 0;
    if (isLive && misc) {
      const baseSec = misc.timerSeconds ?? 0;
      let extraSec = 0;
      if (misc.timerDirection === 1 && misc.timerUpdateTimestampMsec) {
        extraSec = Math.max(0, Math.floor((Date.now() - misc.timerUpdateTimestampMsec) / 1000));
      }
      minute = Math.max(1, Math.min(90, Math.floor((baseSec + extraSec) / 60)));
    }

    parsed.push({
      source: 'fonbet',
      externalId: String(ev.id),
      league,
      homeName: ev.team1.trim(),
      awayName: ev.team2.trim(),
      status: isLive ? 'live' : 'prematch',
      minute,
      homeGoals: misc?.score1 ?? 0,
      awayGoals: misc?.score2 ?? 0,
      startTimeEpochSec: ev.startTime ?? 0,
      totals,
    });
  }

  return parsed;
}

export async function fetchFonbetEvents(): Promise<ParserFetchResult> {
  const envUrl =
    typeof process !== 'undefined' && process.env ? process.env.FONBET_FEED_URL : undefined;
  const url = envUrl || DEFAULT_FONBET_URL;
  const start = Date.now();
  const host = new URL(url).host;
  const isBrowser = typeof window !== 'undefined';

  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 9000);
    const headers: Record<string, string> = {
      Accept: 'application/json',
    };
    if (!isBrowser) {
      headers['User-Agent'] = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36';
    }
    const resp = await fetch(url, {
      headers,
      signal: ctrl.signal,
    });
    clearTimeout(timer);

    const latencyMs = Date.now() - start;
    if (!resp.ok) {
      return {
        status: {
          id: 'fonbet',
          name: 'Фонбет',
          role: 'Коэффициенты ТБ/ТМ и Live-линия',
          status: resp.status === 403 || resp.status === 401 ? 'blocked_waf' : 'error',
          httpStatus: resp.status,
          latencyMs,
          eventsCount: 0,
          lastSyncIso: new Date().toISOString(),
          endpointHost: host,
          note: `Ответ сервера HTTP ${resp.status}`,
        },
        events: [],
      };
    }

    const payload = (await resp.json()) as FonbetRawPayload;
    const events = parseFonbetPayload(payload);

    return {
      status: {
        id: 'fonbet',
        name: 'Фонбет',
        role: 'Коэффициенты ТБ/ТМ и Live-линия',
        status: 'online',
        httpStatus: resp.status,
        latencyMs,
        eventsCount: events.length,
        lastSyncIso: new Date().toISOString(),
        endpointHost: host,
        note: `Активен · ${events.length} футбольных матчей с тоталами`,
      },
      events,
    };
  } catch (err) {
    return {
      status: {
        id: 'fonbet',
        name: 'Фонбет',
        role: 'Коэффициенты ТБ/ТМ и Live-линия',
        status: 'error',
        httpStatus: null,
        latencyMs: Date.now() - start,
        eventsCount: 0,
        lastSyncIso: new Date().toISOString(),
        endpointHost: host,
        note: err instanceof Error ? err.message : 'Ошибка подключения',
      },
      events: [],
    };
  }
}
