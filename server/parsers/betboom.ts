import type { ParsedMatchEvent, ParsedTotalLine, ParserFetchResult } from './types.ts';

const DEFAULT_BETBOOM_URL = 'https://sport.betboom.ru/api/sport/events/live?sportId=1';

export interface BetboomRawEvent {
  id?: string | number;
  leagueName?: string;
  tournament?: { name?: string };
  homeTeam?: { name?: string };
  awayTeam?: { name?: string };
  team1?: string;
  team2?: string;
  isLive?: boolean;
  minute?: number;
  score?: { home?: number; away?: number };
  startTimestamp?: number;
  markets?: Array<{
    type?: string;
    name?: string;
    outcomes?: Array<{
      type?: string;
      name?: string;
      line?: number;
      odds?: number;
    }>;
  }>;
}

export interface BetboomRawPayload {
  events?: BetboomRawEvent[];
  data?: { events?: BetboomRawEvent[] };
}

export function parseBetboomPayload(payload: BetboomRawPayload): ParsedMatchEvent[] {
  const list = payload.events ?? payload.data?.events ?? [];
  const results: ParsedMatchEvent[] = [];

  for (const ev of list) {
    const home = ev.homeTeam?.name ?? ev.team1;
    const away = ev.awayTeam?.name ?? ev.team2;
    if (!home || !away) continue;

    const lineMap = new Map<number, { over?: number; under?: number }>();
    for (const mkt of ev.markets ?? []) {
      const mName = (mkt.name ?? mkt.type ?? '').toLowerCase();
      if (!mName.includes('total') && !mName.includes('тотал')) continue;
      for (const out of mkt.outcomes ?? []) {
        const line = Number(out.line);
        const odds = Number(out.odds);
        if (!Number.isFinite(line) || !Number.isFinite(odds) || odds <= 1.01) continue;
        const entry = lineMap.get(line) ?? {};
        const oName = (out.type ?? out.name ?? '').toLowerCase();
        if (oName.includes('over') || oName.includes('бол') || oName.includes('тб')) {
          entry.over = odds;
        } else if (oName.includes('under') || oName.includes('мен') || oName.includes('тм')) {
          entry.under = odds;
        }
        lineMap.set(line, entry);
      }
    }

    const totals: ParsedTotalLine[] = [];
    for (const [line, pair] of lineMap.entries()) {
      if (pair.over && pair.under) {
        totals.push({ line, overOdds: pair.over, underOdds: pair.under });
      }
    }
    totals.sort((a, b) => a.line - b.line);

    results.push({
      source: 'betboom',
      externalId: String(ev.id ?? `${home}_${away}`),
      league: ev.leagueName ?? ev.tournament?.name ?? 'BetBoom Футбол',
      homeName: home.trim(),
      awayName: away.trim(),
      status: ev.isLive ? 'live' : 'prematch',
      minute: ev.minute ?? 0,
      homeGoals: ev.score?.home ?? 0,
      awayGoals: ev.score?.away ?? 0,
      startTimeEpochSec: ev.startTimestamp ?? 0,
      totals,
    });
  }

  return results;
}

export async function fetchBetboomEvents(): Promise<ParserFetchResult> {
  const envUrl =
    typeof process !== 'undefined' && process.env ? process.env.BETBOOM_FEED_URL : undefined;
  const url = envUrl || DEFAULT_BETBOOM_URL;
  const start = Date.now();
  const host = new URL(url).host;
  const isBrowser = typeof window !== 'undefined';

  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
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
    const contentType = resp.headers.get('content-type') ?? '';
    if (!resp.ok || !contentType.includes('application/json')) {
      return {
        status: {
          id: 'betboom',
          name: 'BetBoom',
          role: 'Линия коэффициентов ТБ/ТМ',
          status: resp.status === 401 || resp.status === 403 ? 'blocked_waf' : 'error',
          httpStatus: resp.status,
          latencyMs,
          eventsCount: 0,
          lastSyncIso: new Date().toISOString(),
          endpointHost: host,
          note:
            resp.status === 401 || resp.status === 403
              ? `Региональное ограничение BetBoom (HTTP ${resp.status}). Не влияет на расчёт ТБ; линию можно загрузить во вкладке «Источники».`
              : `Ответ HTTP ${resp.status} (не JSON)`,
        },
        events: [],
      };
    }

    const payload = (await resp.json()) as BetboomRawPayload;
    const events = parseBetboomPayload(payload);

    return {
      status: {
        id: 'betboom',
        name: 'BetBoom',
        role: 'Линия коэффициентов ТБ/ТМ',
        status: 'online',
        httpStatus: resp.status,
        latencyMs,
        eventsCount: events.length,
        lastSyncIso: new Date().toISOString(),
        endpointHost: host,
        note: `Активен · ${events.length} матчей`,
      },
      events,
    };
  } catch {
    return {
      status: {
        id: 'betboom',
        name: 'BetBoom',
        role: 'Линия коэффициентов ТБ/ТМ',
        status: 'blocked_waf',
        httpStatus: null,
        latencyMs: Date.now() - start,
        eventsCount: 0,
        lastSyncIso: new Date().toISOString(),
        endpointHost: host,
        note: 'Домен BetBoom ограничен для облачных IP. Прогнозы ТБ работают через Фонбет и Flashscore; BetBoom можно подключить через импорт JSON или RU-релей.',
      },
      events: [],
    };
  }
}
