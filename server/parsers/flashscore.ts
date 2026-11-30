import type {
  ParsedLiveStats,
  ParsedMatchEvent,
  ParserFetchResult,
} from './types.ts';

const DEFAULT_FLASHSCORE_URL = 'https://global.flashscore.ninja/2/x/feed/f_1_0_3_ru_1';
const FSIGN_HEADER = 'SW9D1eZo';

function parseKvBlock(raw: string): Record<string, string> {
  const out: Record<string, string> = {};
  const parts = raw.split('¬');
  for (const part of parts) {
    const sep = part.indexOf('÷');
    if (sep > 0) {
      const k = part.slice(0, sep);
      const v = part.slice(sep + 1);
      out[k] = v;
    }
  }
  return out;
}

/**
 * Parses Flashscore's ¬/÷ delimited feed into structured football match events.
 */
export function parseFlashscoreFeed(rawFeed: string): ParsedMatchEvent[] {
  if (!rawFeed || rawFeed.length < 10) return [];

  const blocks = rawFeed.split('~');
  let currentLeague = 'Футбол';
  const events: ParsedMatchEvent[] = [];

  for (const block of blocks) {
    if (!block) continue;
    const kv = parseKvBlock(block);

    if (kv['ZA']) {
      currentLeague = kv['ZA'].trim();
      continue;
    }

    const matchId = kv['AA'];
    const homeName = kv['AE'];
    const awayName = kv['AF'];
    if (!matchId || !homeName || !awayName) continue;

    // Flashscore AB: 1 = scheduled/prematch, 2 = live, 3 = finished
    const ab = kv['AB'] ?? '1';
    const status: 'live' | 'prematch' | 'finished' =
      ab === '2' ? 'live' : ab === '3' ? 'finished' : 'prematch';

    const homeGoals = Number.parseInt(kv['AG'] ?? '0', 10) || 0;
    const awayGoals = Number.parseInt(kv['AH'] ?? '0', 10) || 0;
    const startEpoch = Number.parseInt(kv['AD'] ?? '0', 10) || 0;

    // Estimate elapsed minute from period timestamp AO if live
    let minute = 0;
    if (status === 'live') {
      const ao = Number.parseInt(kv['AO'] ?? '0', 10);
      if (ao > 1000000000) {
        const nowSec = Math.floor(Date.now() / 1000);
        const diffMin = Math.max(1, Math.min(90, Math.round((nowSec - ao) / 60)));
        // AC === '13' or '38' often indicates 2nd half in Flashscore feeds
        const isSecondHalf = kv['AC'] === '13' || kv['AC'] === '38' || kv['BX'] === '2';
        minute = isSecondHalf ? Math.min(90, 45 + diffMin) : Math.min(45, diffMin);
      } else {
        minute = 45;
      }
    } else if (status === 'finished') {
      minute = 90;
    }

    events.push({
      source: 'flashscore',
      externalId: matchId,
      league: currentLeague,
      homeName: homeName.trim(),
      awayName: awayName.trim(),
      status,
      minute,
      homeGoals,
      awayGoals,
      startTimeEpochSec: startEpoch,
      totals: [],
    });
  }

  return events;
}

function parsePctOrFloat(val: string | undefined): number | undefined {
  if (!val) return undefined;
  const cleaned = val.replace('%', '').trim();
  const num = Number.parseFloat(cleaned);
  return Number.isFinite(num) ? num : undefined;
}

/**
 * Parses Flashscore df_st_1_<id> match statistics feed.
 */
export function parseFlashscoreStats(rawStats: string): ParsedLiveStats {
  const stats: ParsedLiveStats = {};
  if (!rawStats || rawStats.length < 10) return stats;

  const blocks = rawStats.split('~');
  for (const block of blocks) {
    const kv = parseKvBlock(block);
    const label = (kv['SG'] ?? '').toLowerCase();
    const homeVal = parsePctOrFloat(kv['SH']);
    const awayVal = parsePctOrFloat(kv['SI']);
    if (homeVal === undefined || awayVal === undefined) continue;

    if (label.includes('possession') || label.includes('владение')) {
      stats.possessionHome = Math.round(homeVal);
    } else if (label.includes('expected goals') || label === 'xg') {
      stats.xgHome = homeVal;
      stats.xgAway = awayVal;
    } else if (label.includes('shots on target') || label.includes('удары в створ')) {
      stats.shotsOnTargetHome = Math.round(homeVal);
      stats.shotsOnTargetAway = Math.round(awayVal);
    } else if (label.includes('total shots') || label.includes('всего ударов')) {
      stats.totalShotsHome = Math.round(homeVal);
      stats.totalShotsAway = Math.round(awayVal);
    } else if (label.includes('corner') || label.includes('угловые')) {
      stats.cornersHome = Math.round(homeVal);
      stats.cornersAway = Math.round(awayVal);
    } else if (label.includes('dangerous attacks') || label.includes('опасные атаки')) {
      stats.dangerousAttacksHome = Math.round(homeVal);
      stats.dangerousAttacksAway = Math.round(awayVal);
    }
  }

  return stats;
}

export async function fetchFlashscoreFeed(): Promise<ParserFetchResult> {
  const envUrl =
    typeof process !== 'undefined' && process.env ? process.env.FLASHSCORE_FEED_URL : undefined;
  const url = envUrl || DEFAULT_FLASHSCORE_URL;
  const start = Date.now();
  const host = new URL(url).host;
  const isBrowser = typeof window !== 'undefined';

  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 7000);
    const headers: Record<string, string> = {
      'x-fsign': FSIGN_HEADER,
      Accept: '*/*',
    };
    if (!isBrowser) {
      headers['User-Agent'] = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36';
    }
    const resp = await fetch(url, {
      headers,
      signal: ctrl.signal,
    });
    clearTimeout(timer);

    const text = await resp.text();
    const latencyMs = Date.now() - start;

    if (!resp.ok || text.length < 20) {
      return {
        status: {
          id: 'flashscore',
          name: 'Flashscore',
          role: 'Статистика матчей, счёт и xG',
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

    const events = parseFlashscoreFeed(text);
    return {
      status: {
        id: 'flashscore',
        name: 'Flashscore',
        role: 'Статистика матчей, счёт и xG',
        status: 'online',
        httpStatus: resp.status,
        latencyMs,
        eventsCount: events.length,
        lastSyncIso: new Date().toISOString(),
        endpointHost: host,
        note: `Активен · ${events.length} матчей (Live и расписание)`,
      },
      events,
    };
  } catch (err) {
    return {
      status: {
        id: 'flashscore',
        name: 'Flashscore',
        role: 'Статистика матчей, счёт и xG',
        status: 'error',
        httpStatus: null,
        latencyMs: Date.now() - start,
        eventsCount: 0,
        lastSyncIso: new Date().toISOString(),
        endpointHost: host,
        note: err instanceof Error ? err.message : 'Сетевая ошибка',
      },
      events: [],
    };
  }
}

const VALID_FS_ID = /^[a-zA-Z0-9]{4,16}$/;

export async function fetchFlashscoreMatchStats(matchId: string): Promise<ParsedLiveStats | null> {
  if (!VALID_FS_ID.test(matchId)) return null;
  const statsUrl = `https://global.flashscore.ninja/2/x/feed/df_st_1_${matchId}`;
  const isBrowser = typeof window !== 'undefined';

  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    const headers: Record<string, string> = {
      'x-fsign': FSIGN_HEADER,
    };
    if (!isBrowser) {
      headers['User-Agent'] = 'Mozilla/5.0';
    }
    const resp = await fetch(statsUrl, {
      headers,
      signal: ctrl.signal,
    });
    clearTimeout(timer);
    if (!resp.ok) return null;
    const text = await resp.text();
    return parseFlashscoreStats(text);
  } catch {
    return null;
  }
}
