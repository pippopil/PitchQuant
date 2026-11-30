import type { ParsedMatchEvent, ParsedTotalLine, ParserFetchResult } from './types.ts';

const DEFAULT_1X_URL =
  'https://1xstavka.ru/LiveFeed/Get1x2_VZip?sports=1&count=40&lng=ru&mode=4';

export interface OnexRawEvent {
  I?: number;
  L?: string;
  O1?: string;
  O2?: string;
  S?: number;
  SC?: {
    CP?: number;
    FS?: { S1?: number; S2?: number };
    TS?: number;
  };
  E?: Array<{
    G?: number;
    T?: number;
    P?: number;
    C?: number;
  }>;
}

export interface OnexRawPayload {
  Value?: OnexRawEvent[];
}

/**
 * Parses 1xStavka Get1x2_VZip JSON structure (G=17 Total market: T=9 Over, T=10 Under).
 */
export function parseOnexstavkaPayload(payload: OnexRawPayload): ParsedMatchEvent[] {
  const list = payload.Value ?? [];
  const results: ParsedMatchEvent[] = [];

  for (const ev of list) {
    if (!ev.O1 || !ev.O2) continue;

    const lineMap = new Map<number, { over?: number; under?: number }>();
    for (const odd of ev.E ?? []) {
      if (odd.G !== 17) continue;
      const line = Number(odd.P);
      const coef = Number(odd.C);
      if (!Number.isFinite(line) || !Number.isFinite(coef) || coef <= 1.01) continue;
      const pair = lineMap.get(line) ?? {};
      if (odd.T === 9) pair.over = coef;
      if (odd.T === 10) pair.under = coef;
      lineMap.set(line, pair);
    }

    const totals: ParsedTotalLine[] = [];
    for (const [line, pair] of lineMap.entries()) {
      if (pair.over && pair.under) {
        totals.push({ line, overOdds: pair.over, underOdds: pair.under });
      }
    }
    totals.sort((a, b) => a.line - b.line);

    const minute = ev.SC?.TS ? Math.max(1, Math.min(90, Math.floor(ev.SC.TS / 60))) : 0;

    results.push({
      source: '1xstavka',
      externalId: String(ev.I ?? `${ev.O1}_${ev.O2}`),
      league: ev.L ?? '1xСтавка Футбол',
      homeName: ev.O1.trim(),
      awayName: ev.O2.trim(),
      status: ev.SC ? 'live' : 'prematch',
      minute,
      homeGoals: ev.SC?.FS?.S1 ?? 0,
      awayGoals: ev.SC?.FS?.S2 ?? 0,
      startTimeEpochSec: ev.S ?? 0,
      totals,
    });
  }

  return results;
}

export async function fetchOnexstavkaEvents(): Promise<ParserFetchResult> {
  const envUrl =
    typeof process !== 'undefined' && process.env ? process.env.ONEXSTAVKA_FEED_URL : undefined;
  const url = envUrl || DEFAULT_1X_URL;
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
          id: '1xstavka',
          name: '1xСтавка',
          role: 'Линия коэффициентов ТБ/ТМ',
          status: resp.status === 403 || resp.status === 203 || resp.status === 401 ? 'blocked_waf' : 'error',
          httpStatus: resp.status,
          latencyMs,
          eventsCount: 0,
          lastSyncIso: new Date().toISOString(),
          endpointHost: host,
          note:
            resp.status === 403 || resp.status === 203
              ? `Облачный сервер ограничен Cloudflare (HTTP ${resp.status}). Прогнозы ТБ работают через Фонбет и Flashscore; 1xСтавка подключается через импорт JSON из браузера или RU-релей.`
              : `Ответ HTTP ${resp.status}`,
        },
        events: [],
      };
    }

    const payload = (await resp.json()) as OnexRawPayload;
    const events = parseOnexstavkaPayload(payload);

    return {
      status: {
        id: '1xstavka',
        name: '1xСтавка',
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
        id: '1xstavka',
        name: '1xСтавка',
        role: 'Линия коэффициентов ТБ/ТМ',
        status: 'blocked_waf',
        httpStatus: null,
        latencyMs: Date.now() - start,
        eventsCount: 0,
        lastSyncIso: new Date().toISOString(),
        endpointHost: host,
        note: 'Нет прямого ответа от 1xСтавка (ограничение сети/WAF). Подключите линию через импорт JSON из браузера или RU-релей.',
      },
      events: [],
    };
  }
}
