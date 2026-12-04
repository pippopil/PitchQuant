import type {
  ParsedLiveStats,
  ParsedMatchEvent,
  ParserFetchResult,
} from './types.ts';
import {
  parseFlashscoreSummaryScore,
  type FlashscoreSummaryScore,
} from './scoreValidator.ts';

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

    const leagueLower = currentLeague.toLowerCase();
    if (
      leagueLower.includes('esports') ||
      leagueLower.includes('simulated') ||
      leagueLower.includes('srl') ||
      leagueLower.includes('virtual')
    ) {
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

    const homeGoals = status === 'prematch' ? 0 : Math.max(0, Number.parseInt(kv['AG'] ?? '0', 10) || 0);
    const awayGoals = status === 'prematch' ? 0 : Math.max(0, Number.parseInt(kv['AH'] ?? '0', 10) || 0);
    const startEpoch = Number.parseInt(kv['AD'] ?? '0', 10) || 0;

    // Estimate elapsed minute accurately using period code AC and period start timestamp AO
    // AC='12': 1st half, AC='38': Half-Time break (45'), AC='13': 2nd half, AC='46'/'40'/'41'/'42': ET/Pen
    let minute = 0;
    if (status === 'live') {
      const ac = kv['AC'] ?? '';
      if (ac === '38') {
        minute = 45;
      } else if (ac === '46' || ac === '40' || ac === '41' || ac === '42') {
        minute = 90;
      } else {
        const ao = Number.parseInt(kv['AO'] ?? '0', 10);
        if (ao > 1000000000) {
          const nowSec = Math.floor(Date.now() / 1000);
          const diffMin = Math.max(1, Math.min(50, Math.round((nowSec - ao) / 60)));
          const isSecondHalf = ac === '13' || kv['BX'] === '2';
          minute = isSecondHalf ? Math.min(90, 45 + diffMin) : Math.min(45, diffMin);
        } else {
          minute = ac === '13' ? 46 : 1;
        }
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

export async function fetchFlashscoreFeed(
  options?: { bypassCache?: boolean }
): Promise<ParserFetchResult> {
  const envUrl =
    typeof process !== 'undefined' && process.env ? process.env.FLASHSCORE_FEED_URL : undefined;
  const baseUrl = envUrl || DEFAULT_FLASHSCORE_URL;
  const url = options?.bypassCache
    ? `${baseUrl}${baseUrl.includes('?') ? '&' : '?'}_t=${Date.now()}`
    : baseUrl;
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
      cache: options?.bypassCache ? 'no-store' : 'default',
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

export async function fetchFlashscoreMatchStats(
  matchId: string,
  options?: { bypassCache?: boolean }
): Promise<ParsedLiveStats | null> {
  if (!VALID_FS_ID.test(matchId)) return null;
  const baseUrl = `https://global.flashscore.ninja/2/x/feed/df_st_1_${matchId}`;
  const statsUrl = options?.bypassCache ? `${baseUrl}?_t=${Date.now()}` : baseUrl;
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
      cache: options?.bypassCache ? 'no-store' : 'default',
    });
    clearTimeout(timer);
    if (!resp.ok) return null;
    const text = await resp.text();
    return parseFlashscoreStats(text);
  } catch {
    return null;
  }
}

export async function fetchFlashscoreMatchSummary(
  matchId: string,
  options?: { bypassCache?: boolean }
): Promise<FlashscoreSummaryScore | null> {
  if (!VALID_FS_ID.test(matchId)) return null;
  const baseUrl = `https://global.flashscore.ninja/2/x/feed/df_sui_1_${matchId}`;
  const summaryUrl = options?.bypassCache ? `${baseUrl}?_t=${Date.now()}` : baseUrl;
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
    const resp = await fetch(summaryUrl, {
      headers,
      signal: ctrl.signal,
      cache: options?.bypassCache ? 'no-store' : 'default',
    });
    clearTimeout(timer);
    if (!resp.ok) return null;
    const text = await resp.text();
    return parseFlashscoreSummaryScore(text);
  } catch {
    return null;
  }
}
