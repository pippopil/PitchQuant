import {
  fetchFlashscoreFeed,
  fetchFlashscoreMatchStats,
  fetchFlashscoreMatchSummary,
} from './flashscore.ts';
import { fetchFonbetEvents } from './fonbet.ts';
import { fetchBetboomEvents } from './betboom.ts';
import { fetchOnexstavkaEvents } from './onexstavka.ts';
import {
  validateScoreVsStats,
  type FlashscoreSummaryScore,
} from './scoreValidator.ts';
import type {
  ParsedLiveStats,
  ParsedMatchEvent,
  ParsedTotalLine,
  SourceConnectorStatus,
} from './types.ts';
import type {
  BookmakerOddsQuote,
  FootballMatch,
  ScoreValidationInfo,
  TeamStats,
  TrendPoint,
} from '../../src/types/analytics.ts';

const CACHE_TTL_MS = 10_000;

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
  црвена: 'crvena',
  звезда: 'zvezda',
  чорум: 'corum',
  нек: 'nec',
  полис: 'police',
};

const GENERIC_TEAM_WORDS = new Set([
  'fc', 'fk', 'sc', 'cf', 'ac', 'as', 'ss', 'cd', 'ud', 'sd', 'rc', 'nk', 'sk', 'bk', 'ik', 'if',
  'sport', 'sports', 'club', 'clube', 'united', 'utd', 'city', 'athletic', 'atletico',
  'real', 'olympic', 'olympique', 'dynamo', 'dinamo', 'bld', 'belediyespor', 'spor',
  'фк', 'ск', 'мфк', 'спорт', 'клуб', 'сити', 'юнайтед',
]);

export function transliterateToLat(input: string): string {
  let out = '';
  for (const ch of input.toLowerCase()) {
    out += CYR_TO_LAT[ch] ?? ch;
  }
  return out;
}

interface TeamProfile {
  normalized: string;
  tokens: string[];
  distinctive: string[];
  isWomen: boolean;
  youthTag: string | null;
  reserveTag: boolean;
}

function extractTeamProfile(rawName: string): TeamProfile {
  const lower = rawName.toLowerCase();
  const isWomen =
    /\(\s*(ж|жен|w)\s*\)/i.test(lower) ||
    /\b(women|woman|fem|femenino|женщины|w)\b/i.test(lower);
  const youthMatch = lower.match(/\bu[-\s]?(18|19|20|21|22|23)\b|\bдо\s*(18|19|20|21|22|23)\b/);
  const youthTag = youthMatch ? `u${youthMatch[1] || youthMatch[2]}` : null;
  const reserveTag = /(^|\s)(2|ii|b|мол)(\s|$)/i.test(lower.replace(/\([^)]*\)/g, ' '));

  const cleaned = lower
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\bu[-\s]?(18|19|20|21|22|23)\b/g, ' ')
    .replace(/(^|\s)(fc|fk|sc|cf|ac|as|ss|cd|ud|sd|rc|фк|ск|мфк)(?=\s|$)/gi, ' ')
    .replace(/[^a-zа-яё0-9\s]/gi, ' ')
    .trim();

  const tokens = cleaned
    .split(/\s+/)
    .filter((t) => t.length >= 1 && t !== 'w' && t !== 'ж')
    .map((t) => TEAM_ALIASES[t] ?? transliterateToLat(t));

  const distinctive = tokens.filter((t) => t.length >= 2 && !GENERIC_TEAM_WORDS.has(t));
  return {
    normalized: tokens.filter((t) => t.length > 1).join(' '),
    tokens,
    distinctive: distinctive.length > 0 ? distinctive : tokens.filter((t) => t.length > 1),
    isWomen,
    youthTag,
    reserveTag,
  };
}

export function normalizeTeamName(name: string): string {
  return extractTeamProfile(name).normalized;
}

function phoneticKey(token: string): string {
  return token
    .replace(/shch|sch/g, 'sh')
    .replace(/dzh/g, 'j')
    .replace(/zh/g, 'j')
    .replace(/ts|ch/g, 'c')
    .replace(/kh/g, 'h')
    .replace(/y/g, 'i')
    .replace(/c/g, 'k')
    .replace(/ph/g, 'f')
    .replace(/w/g, 'v')
    .replace(/(.)\1+/g, '$1');
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > 3) return 99;
  const m = a.length;
  const n = b.length;
  const dp = new Array<number>(n + 1);
  for (let j = 0; j <= n; j++) dp[j] = j;
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const tmp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = tmp;
    }
  }
  return dp[n];
}

function tokensCompatible(w1: string, w2: string): boolean {
  if (w1 === w2) return true;
  const p1 = phoneticKey(w1);
  const p2 = phoneticKey(w2);
  if (p1 === p2) return true;
  const minLen = Math.min(w1.length, w2.length);
  const maxLen = Math.max(w1.length, w2.length);
  if (minLen >= 5 && (w1.startsWith(w2) || w2.startsWith(w1) || p1.startsWith(p2) || p2.startsWith(p1))) {
    return true;
  }
  if (minLen >= 5 && maxLen >= 5) {
    const dist = Math.min(levenshtein(w1, w2), levenshtein(p1, p2));
    return minLen >= 8 ? dist <= 2 : dist <= 1;
  }
  return false;
}

function singleTeamScore(pA: TeamProfile, pB: TeamProfile): number {
  if (pA.isWomen !== pB.isWomen) return 0;
  if (pA.youthTag !== pB.youthTag) return 0;
  if (pA.reserveTag !== pB.reserveTag) return 0;
  if (!pA.normalized || !pB.normalized) return 0;
  if (pA.normalized === pB.normalized) return 100;

  const dA = pA.distinctive;
  const dB = pB.distinctive;
  if (dA.length === 0 || dB.length === 0) return 0;

  let matchedCount = 0;
  for (const wA of dA) {
    if (dB.some((wB) => tokensCompatible(wA, wB))) {
      matchedCount += 1;
    }
  }
  if (matchedCount === 0) return 0;

  // Check if short 1-char initial (like "d" in "Боруссия Д") matches city in other team ("Dortmund")
  let initialMatch = false;
  if (pA.tokens.length >= 2 && pB.tokens.length >= 2) {
    const shortA = pA.tokens.find((t) => t.length === 1);
    const shortB = pB.tokens.find((t) => t.length === 1);
    if (shortA && pB.tokens.some((t) => t.length > 2 && t.startsWith(shortA))) initialMatch = true;
    if (shortB && pA.tokens.some((t) => t.length > 2 && t.startsWith(shortB))) initialMatch = true;
  }

  const overlapRatio = matchedCount / Math.min(dA.length, dB.length);
  if (overlapRatio >= 1) return 85 + (initialMatch ? 5 : 0);
  if (matchedCount >= 1 && (minSingleWordStrong(dA, dB) || initialMatch)) {
    return 60 + matchedCount * 10;
  }
  return 0;
}

function minSingleWordStrong(dA: string[], dB: string[]): boolean {
  // Single shared token only counts if one side has 1 distinctive word (e.g., "Интер" vs "Inter Milan")
  if (Math.min(dA.length, dB.length) === 1) {
    return dA.some((wA) => wA.length >= 4 && dB.some((wB) => tokensCompatible(wA, wB)));
  }
  // If both sides have >= 2 distinctive words (e.g. "Slaven Belupo" vs "Slavonija Pozega"), require >= 2 matches
  return false;
}

export function areTeamsMatching(
  homeA: string,
  awayA: string,
  homeB: string,
  awayB: string
): boolean {
  const h1 = extractTeamProfile(homeA);
  const a1 = extractTeamProfile(awayA);
  const h2 = extractTeamProfile(homeB);
  const a2 = extractTeamProfile(awayB);
  return singleTeamScore(h1, h2) > 0 && singleTeamScore(a1, a2) > 0;
}

function findBestEventMatch(
  ev: ParsedMatchEvent,
  candidates: ParsedMatchEvent[]
): ParsedMatchEvent | undefined {
  const h1 = extractTeamProfile(ev.homeName);
  const a1 = extractTeamProfile(ev.awayName);
  let best: ParsedMatchEvent | undefined;
  let bestScore = 0;

  for (const cand of candidates) {
    if (ev.startTimeEpochSec > 0 && cand.startTimeEpochSec > 0) {
      if (Math.abs(ev.startTimeEpochSec - cand.startTimeEpochSec) > 6 * 3600) {
        continue;
      }
    }
    if (
      (ev.status === 'prematch' && cand.status === 'finished') ||
      (ev.status === 'finished' && cand.status === 'prematch')
    ) {
      continue;
    }

    const sHome = singleTeamScore(h1, extractTeamProfile(cand.homeName));
    if (sHome === 0) continue;
    const sAway = singleTeamScore(a1, extractTeamProfile(cand.awayName));
    if (sAway === 0) continue;

    let score = sHome + sAway;
    if (ev.status === cand.status) score += 40;
    if (ev.startTimeEpochSec > 0 && cand.startTimeEpochSec > 0) {
      const timeDiff = Math.abs(ev.startTimeEpochSec - cand.startTimeEpochSec);
      if (timeDiff <= 900) score += 30;
    }

    if (score > bestScore) {
      bestScore = score;
      best = cand;
    }
  }
  return best;
}

function leaguePriorityScore(league: string, status: string): number {
  const l = league.toLowerCase();
  // Real-time live matches ALWAYS rank above upcoming prematch matches
  let score = status === 'live' ? 1000 : status === 'prematch' ? 0 : -1000;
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
    l.includes('португал') ||
    l.includes('кубок')
  ) {
    score += 40;
  }
  return score;
}

function deriveTeamStatsFromLine(
  name: string,
  totals: ParsedTotalLine[],
  isHome: boolean,
  stats?: ParsedLiveStats,
  currentTotalGoals = 0,
  elapsedMinute = 0
): TeamStats {
  const line25 = totals.find((t) => Math.abs(t.line - 2.5) < 0.05);
  const refLine = line25 ?? totals[0];
  const rawOver = refLine ? 1 / Math.max(1.02, refLine.overOdds) : 0.52;
  const rawUnder = refLine ? 1 / Math.max(1.02, refLine.underOdds) : 0.52;
  const deviggedOver = rawOver / Math.max(0.01, rawOver + rawUnder);
  // Convert de-vigged line probability to expected remaining+current total goals
  const estTotalFromLine = refLine
    ? refLine.line + 0.35 + (deviggedOver - 0.5) * 2.1
    : 2.65;
  // Normalize back to full-90 prematch baseline if live goals already occurred
  const remainingFrac = elapsedMinute > 0 ? Math.max(0.2, (90 - Math.min(82, elapsedMinute)) / 90) : 1;
  const remainingImplied = Math.max(0.6, estTotalFromLine - currentTotalGoals);
  const prematchBaselineTotal =
    elapsedMinute > 0
      ? Math.min(3.45, Math.max(1.65, currentTotalGoals * 0.45 + (remainingImplied / remainingFrac) * 0.55))
      : Math.min(3.45, Math.max(1.65, estTotalFromLine));

  const impliedOver25 = Math.min(0.84, Math.max(0.28, (prematchBaselineTotal - 1.55) / 2.25));
  const baseMatchXG = prematchBaselineTotal;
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
  const now = new Date();
  const mskDateFmt = new Intl.DateTimeFormat('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    timeZone: 'Europe/Moscow',
  });
  const mskTimeStr = d.toLocaleTimeString('ru-RU', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Europe/Moscow',
  });
  if (mskDateFmt.format(d) === mskDateFmt.format(now)) {
    return mskTimeStr;
  }
  return `${mskDateFmt.format(d)} ${mskTimeStr}`;
}

function toFootballMatch(
  primary: ParsedMatchEvent,
  fsMatch: ParsedMatchEvent | undefined,
  quotes: BookmakerOddsQuote[]
): FootballMatch {
  const stats = fsMatch?.stats;
  const effectiveStatus: 'live' | 'prematch' | 'finished' =
    primary.status === 'live' && fsMatch?.status === 'finished'
      ? 'finished'
      : primary.status;

  const isLive = effectiveStatus === 'live';
  const isFinished = effectiveStatus === 'finished';

  // Use authoritative Flashscore score & halftime awareness when Flashscore has live/finished state; never Math.max across feeds
  let minute = 0;
  let homeGoals = 0;
  let awayGoals = 0;

  if (isLive) {
    if (fsMatch && fsMatch.status === 'live') {
      homeGoals = fsMatch.homeGoals;
      awayGoals = fsMatch.awayGoals;
      minute =
        fsMatch.minute === 45 && primary.minute >= 45 && primary.minute <= 55
          ? 45
          : primary.minute > 0
            ? primary.minute
            : fsMatch.minute;
    } else {
      homeGoals = primary.homeGoals;
      awayGoals = primary.awayGoals;
      minute = primary.minute;
    }
  } else if (isFinished) {
    minute = 90;
    homeGoals = fsMatch?.status === 'finished' ? fsMatch.homeGoals : primary.homeGoals;
    awayGoals = fsMatch?.status === 'finished' ? fsMatch.awayGoals : primary.awayGoals;
  }

  const homeTeam = deriveTeamStatsFromLine(
    primary.homeName,
    primary.totals,
    true,
    stats,
    homeGoals + awayGoals,
    isLive ? minute : 0
  );
  const awayTeam = deriveTeamStatsFromLine(
    primary.awayName,
    primary.totals,
    false,
    stats,
    homeGoals + awayGoals,
    isLive ? minute : 0
  );

  // Use real Flashscore xG/shots if parsed, otherwise estimate conservative live xG without goal-compounding
  const homeShots = stats?.shotsOnTargetHome ?? (isLive ? Math.max(homeGoals, Math.round((minute / 90) * 4.2)) : 0);
  const awayShots = stats?.shotsOnTargetAway ?? (isLive ? Math.max(awayGoals, Math.round((minute / 90) * 3.6)) : 0);
  const estHomeXG = stats?.xgHome ?? (isLive ? Number(((homeTeam.xgFor90 * minute) / 90 + Math.min(0.3, homeGoals * 0.1)).toFixed(2)) : 0);
  const estAwayXG = stats?.xgAway ?? (isLive ? Number(((awayTeam.xgFor90 * minute) / 90 + Math.min(0.3, awayGoals * 0.1)).toFixed(2)) : 0);

  const originsList = Array.from(
    new Set([
      primary.source === 'fonbet' ? 'Фонбет' : primary.source,
      ...(fsMatch ? ['Flashscore'] : []),
      ...quotes.map((q) => q.sourceName),
    ])
  );
  const origins = originsList.join(' + ');

  const initialValidationCheck = validateScoreVsStats({
    status: effectiveStatus,
    minute,
    homeGoals,
    awayGoals,
    homeXG: estHomeXG,
    awayXG: estAwayXG,
    homeShotsOnTarget: homeShots,
    awayShotsOnTarget: awayShots,
    hasRealXGStats: stats?.xgHome !== undefined && stats?.xgAway !== undefined,
    hasRealShotsStats:
      stats?.shotsOnTargetHome !== undefined && stats?.shotsOnTargetAway !== undefined,
    crossSourceMismatch:
      Boolean(fsMatch && primary.status === 'live' && fsMatch.status === 'live') &&
      (primary.homeGoals !== fsMatch!.homeGoals || primary.awayGoals !== fsMatch!.awayGoals),
  });

  const initialScoreValidation: ScoreValidationInfo = {
    status: initialValidationCheck.isAnomalous ? 'anomaly_flagged' : 'verified',
    pValue: initialValidationCheck.pValue,
    checkedSources: originsList,
    reason: initialValidationCheck.reason,
    checkedAtIso: new Date().toISOString(),
    recheckTriggered: false,
  };

  return {
    id: `${primary.source}-${primary.externalId}`,
    league: primary.league,
    kickoffTime: isLive ? `Live ${minute}′` : isFinished ? 'Завершён' : formatKickoff(primary.startTimeEpochSec),
    status: effectiveStatus,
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
    scoreValidation: initialScoreValidation,
  };
}

export interface AlternativeRecheckEvidence {
  summaryScore?: FlashscoreSummaryScore | null;
  freshStats?: ParsedLiveStats | null;
  freshFlashscoreEvent?: ParsedMatchEvent | null;
  freshFonbetEvent?: ParsedMatchEvent | null;
  altBookmakerEvents?: ParsedMatchEvent[];
}

/**
 * Purely reconciles an anomalous match using alternative-source evidence and
 * produces an updated FootballMatch with ScoreValidationInfo audit state.
 */
export function reconcileWithAlternativeData(
  match: FootballMatch,
  evidence: AlternativeRecheckEvidence
): FootballMatch {
  const originalScoreStr = `${match.live.homeGoals}:${match.live.awayGoals}`;
  const checkedSources = new Set<string>(match.scoreValidation?.checkedSources ?? []);

  let nextHomeGoals = match.live.homeGoals;
  let nextAwayGoals = match.live.awayGoals;
  let nextMinute = match.live.minute;
  let nextHomeXG = match.live.homeXG;
  let nextAwayXG = match.live.awayXG;
  let nextHomeShots = match.live.homeShotsOnTarget;
  let nextAwayShots = match.live.awayShotsOnTarget;
  let nextHomeDA = match.live.homeDangerousAttacks;
  let nextAwayDA = match.live.awayDangerousAttacks;
  let nextHomeCorners = match.live.homeCorners;
  let nextAwayCorners = match.live.awayCorners;
  let nextPossession = match.live.possessionHome;
  let hasConfirmedGoalSummary = false;

  if (evidence.freshStats) {
    checkedSources.add('Flashscore Stats (перепроверка)');
    if (evidence.freshStats.xgHome !== undefined) nextHomeXG = evidence.freshStats.xgHome;
    if (evidence.freshStats.xgAway !== undefined) nextAwayXG = evidence.freshStats.xgAway;
    if (evidence.freshStats.shotsOnTargetHome !== undefined) {
      nextHomeShots = evidence.freshStats.shotsOnTargetHome;
    }
    if (evidence.freshStats.shotsOnTargetAway !== undefined) {
      nextAwayShots = evidence.freshStats.shotsOnTargetAway;
    }
    if (evidence.freshStats.dangerousAttacksHome !== undefined) {
      nextHomeDA = evidence.freshStats.dangerousAttacksHome;
    }
    if (evidence.freshStats.dangerousAttacksAway !== undefined) {
      nextAwayDA = evidence.freshStats.dangerousAttacksAway;
    }
    if (evidence.freshStats.cornersHome !== undefined) {
      nextHomeCorners = evidence.freshStats.cornersHome;
    }
    if (evidence.freshStats.cornersAway !== undefined) {
      nextAwayCorners = evidence.freshStats.cornersAway;
    }
    if (evidence.freshStats.possessionHome !== undefined) {
      nextPossession = evidence.freshStats.possessionHome;
    }
  }

  // Pick candidate score from authoritative alternative feeds in priority order:
  // 1) Flashscore goal-by-goal Summary (df_sui_1), 2) Fresh Flashscore live feed, 3) Alt bookmaker consensus, 4) Fresh Fonbet
  let authoritativeScore: { home: number; away: number; label: string } | null = null;

  if (evidence.summaryScore) {
    checkedSources.add('Flashscore Summary');
    hasConfirmedGoalSummary = true;
    authoritativeScore = {
      home: evidence.summaryScore.homeGoals,
      away: evidence.summaryScore.awayGoals,
      label: 'Flashscore Summary',
    };
  } else if (evidence.freshFlashscoreEvent && evidence.freshFlashscoreEvent.status === 'live') {
    checkedSources.add('Flashscore Live');
    authoritativeScore = {
      home: evidence.freshFlashscoreEvent.homeGoals,
      away: evidence.freshFlashscoreEvent.awayGoals,
      label: 'Flashscore Live',
    };
    if (evidence.freshFlashscoreEvent.minute === 45 && nextMinute >= 45 && nextMinute <= 55) {
      nextMinute = 45;
    }
  }

  const altMatches = (evidence.altBookmakerEvents ?? []).filter(
    (ev) =>
      ev.status === 'live' &&
      areTeamsMatching(match.homeTeam.name, match.awayTeam.name, ev.homeName, ev.awayName)
  );
  for (const altEv of altMatches) {
    checkedSources.add(altEv.source === 'betboom' ? 'BetBoom' : '1xСтавка');
  }

  if (!authoritativeScore && altMatches.length > 0) {
    authoritativeScore = {
      home: altMatches[0].homeGoals,
      away: altMatches[0].awayGoals,
      label: altMatches[0].source === 'betboom' ? 'BetBoom' : '1xСтавка',
    };
  }

  if (evidence.freshFonbetEvent && evidence.freshFonbetEvent.status === 'live') {
    checkedSources.add('Фонбет (свежий срез)');
    if (!authoritativeScore) {
      authoritativeScore = {
        home: evidence.freshFonbetEvent.homeGoals,
        away: evidence.freshFonbetEvent.awayGoals,
        label: 'Фонбет (свежий срез)',
      };
    }
  }

  if (authoritativeScore) {
    nextHomeGoals = authoritativeScore.home;
    nextAwayGoals = authoritativeScore.away;
  }

  const scoreChanged =
    nextHomeGoals !== match.live.homeGoals || nextAwayGoals !== match.live.awayGoals;

  const postCheck = validateScoreVsStats({
    status: match.status,
    minute: nextMinute,
    homeGoals: nextHomeGoals,
    awayGoals: nextAwayGoals,
    homeXG: nextHomeXG,
    awayXG: nextAwayXG,
    homeShotsOnTarget: nextHomeShots,
    awayShotsOnTarget: nextAwayShots,
    hasRealXGStats: evidence.freshStats?.xgHome !== undefined,
    hasRealShotsStats: evidence.freshStats?.shotsOnTargetHome !== undefined,
    crossSourceMismatch: false,
  });

  let finalStatus: ScoreValidationInfo['status'];
  let finalReason = postCheck.reason ?? match.scoreValidation?.reason;

  if (scoreChanged && !postCheck.isAnomalous) {
    finalStatus = 'rechecked_corrected';
    finalReason = `Счёт скорректирован по источнику ${authoritativeScore?.label ?? 'альт. фида'}: ${originalScoreStr} → ${nextHomeGoals}:${nextAwayGoals}`;
  } else if (scoreChanged) {
    finalStatus = 'rechecked_corrected';
    finalReason = hasConfirmedGoalSummary
      ? `Счёт скорректирован и подтверждён ${authoritativeScore?.label ?? 'альт. фидом'}: ${originalScoreStr} → ${nextHomeGoals}:${nextAwayGoals}`
      : `Счёт обновлён (${originalScoreStr} → ${nextHomeGoals}:${nextAwayGoals}), ${postCheck.reason ?? 'требуется сверка статистики'}`;
  } else if (!postCheck.isAnomalous) {
    finalStatus = 'verified';
    finalReason = undefined;
  } else if (hasConfirmedGoalSummary) {
    finalStatus = 'rechecked_confirmed';
    finalReason = `Счёт ${nextHomeGoals}:${nextAwayGoals} подтверждён лентой голов Flashscore (${postCheck.reason ?? `xG ${(nextHomeXG + nextAwayXG).toFixed(2)}`})`;
  } else {
    finalStatus = 'anomaly_flagged';
  }

  return {
    ...match,
    kickoffTime:
      match.status === 'live' ? `Live ${nextMinute}′` : match.kickoffTime,
    flashscoreId:
      match.flashscoreId ?? evidence.freshFlashscoreEvent?.externalId,
    live: {
      ...match.live,
      minute: nextMinute,
      homeGoals: nextHomeGoals,
      awayGoals: nextAwayGoals,
      homeXG: nextHomeXG,
      awayXG: nextAwayXG,
      homeShotsOnTarget: nextHomeShots,
      awayShotsOnTarget: nextAwayShots,
      homeDangerousAttacks: nextHomeDA,
      awayDangerousAttacks: nextAwayDA,
      homeCorners: nextHomeCorners,
      awayCorners: nextAwayCorners,
      possessionHome: nextPossession,
    },
    scoreValidation: {
      status: finalStatus,
      pValue: postCheck.pValue,
      checkedSources: Array.from(checkedSources),
      reason: finalReason,
      originalScore: scoreChanged ? originalScoreStr : match.scoreValidation?.originalScore,
      checkedAtIso: new Date().toISOString(),
      recheckTriggered: true,
    },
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

  // Keep live events first and limit prematch to next 48 hours so far-future rounds don't crowd out real-time games
  const nowSec = Math.floor(Date.now() / 1000);
  const activeFonbet = fonbetRes.events.filter((ev) => {
    if (ev.status === 'finished') return false;
    if (ev.status === 'prematch' && ev.startTimeEpochSec > nowSec + 48 * 3600) return false;
    return true;
  });

  const liveEvents = activeFonbet
    .filter((e) => e.status === 'live')
    .sort((a, b) => leaguePriorityScore(b.league, b.status) - leaguePriorityScore(a.league, a.status))
    .slice(0, 50);

  const prematchEvents = activeFonbet
    .filter((e) => e.status === 'prematch')
    .sort((a, b) => {
      const pDiff = leaguePriorityScore(b.league, b.status) - leaguePriorityScore(a.league, a.status);
      if (pDiff !== 0) return pDiff;
      return (a.startTimeEpochSec || 0) - (b.startTimeEpochSec || 0);
    })
    .slice(0, 20);

  const rankedFonbet = [...liveEvents, ...prematchEvents];

  // Match against Flashscore events and secondary bookmakers using strict time + category + token matching
  const matchedPairs = rankedFonbet.map((ev) => {
    const fsMatch = findBestEventMatch(ev, fsRes.events);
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

  // Fetch real live match statistics from Flashscore for up to 10 live matched events
  const liveWithFs = matchedPairs
    .filter((p) => p.ev.status === 'live' && p.fsMatch?.status === 'live')
    .slice(0, 10);

  await Promise.all(
    liveWithFs.map(async (pair) => {
      if (!pair.fsMatch) return;
      const stats = await fetchFlashscoreMatchStats(pair.fsMatch.externalId);
      if (stats) {
        pair.fsMatch.stats = stats;
      }
    })
  );

  // Exclude matches that Flashscore already confirmed finished
  const baseMatches: FootballMatch[] = matchedPairs
    .map((p) => toFootballMatch(p.ev, p.fsMatch, p.quotes))
    .filter((m) => m.status !== 'finished');

  // Automatic forced recheck against alternative sources for any score-vs-stats anomaly or source mismatch
  const anomalousIndices = baseMatches
    .map((m, idx) => ({ m, idx }))
    .filter(({ m }) => m.status === 'live' && m.scoreValidation?.status === 'anomaly_flagged')
    .slice(0, 6);

  let matches = baseMatches;
  if (anomalousIndices.length > 0) {
    let freshFeedsPromise:
      | Promise<{ fsEvents: ParsedMatchEvent[]; fbEvents: ParsedMatchEvent[] }>
      | null = null;
    const getFreshAltFeeds = () => {
      if (!freshFeedsPromise) {
        freshFeedsPromise = Promise.all([
          fetchFlashscoreFeed({ bypassCache: true }),
          fetchFonbetEvents({ bypassCache: true }),
        ]).then(([fsFresh, fbFresh]) => ({
          fsEvents: fsFresh.events,
          fbEvents: fbFresh.events,
        }));
      }
      return freshFeedsPromise;
    };

    const updatedByIdx = new Map<number, FootballMatch>();
    await Promise.all(
      anomalousIndices.map(async ({ m, idx }) => {
        const fsId = m.flashscoreId;
        const [summaryScore, freshStats, freshFeeds] = await Promise.all([
          fsId ? fetchFlashscoreMatchSummary(fsId, { bypassCache: true }) : Promise.resolve(null),
          fsId ? fetchFlashscoreMatchStats(fsId, { bypassCache: true }) : Promise.resolve(null),
          getFreshAltFeeds(),
        ]);

        const freshFsEv =
          (fsId ? freshFeeds.fsEvents.find((e) => e.externalId === fsId) : undefined) ??
          freshFeeds.fsEvents.find((e) =>
            areTeamsMatching(m.homeTeam.name, m.awayTeam.name, e.homeName, e.awayName)
          ) ??
          null;

        const freshFbEv =
          freshFeeds.fbEvents.find((e) => `fonbet-${e.externalId}` === m.id) ??
          freshFeeds.fbEvents.find((e) =>
            areTeamsMatching(m.homeTeam.name, m.awayTeam.name, e.homeName, e.awayName)
          ) ??
          null;

        // If fresh Flashscore matched now when initially missing, also pull its goal summary & stats
        let finalSummary = summaryScore;
        let finalStats = freshStats;
        if (!fsId && freshFsEv) {
          const [s2, st2] = await Promise.all([
            fetchFlashscoreMatchSummary(freshFsEv.externalId, { bypassCache: true }),
            fetchFlashscoreMatchStats(freshFsEv.externalId, { bypassCache: true }),
          ]);
          finalSummary = s2;
          finalStats = st2;
        }

        updatedByIdx.set(
          idx,
          reconcileWithAlternativeData(m, {
            summaryScore: finalSummary,
            freshStats: finalStats,
            freshFlashscoreEvent: freshFsEv,
            freshFonbetEvent: freshFbEv,
            altBookmakerEvents: [...betboomRes.events, ...onexRes.events],
          })
        );
      })
    );

    matches = baseMatches.map((m, idx) => updatedByIdx.get(idx) ?? m);
  }

  if (matches.length < 6 && fsRes.events.length > 0) {
    const extraFs = fsRes.events
      .filter(
        (fsEv) =>
          fsEv.status === 'live' &&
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

/**
 * Performs a forced, uncached alternative-source recheck for a single match
 * whose score vs xG/shots triggered a mathematical anomaly (or user request).
 */
export async function recheckSingleMatch(match: FootballMatch): Promise<FootballMatch> {
  const fsId = match.flashscoreId;
  const [fsFeed, fbFeed, bbFeed, oxFeed, summaryScore, freshStats] = await Promise.all([
    fetchFlashscoreFeed({ bypassCache: true }),
    fetchFonbetEvents({ bypassCache: true }),
    fetchBetboomEvents(),
    fetchOnexstavkaEvents(),
    fsId ? fetchFlashscoreMatchSummary(fsId, { bypassCache: true }) : Promise.resolve(null),
    fsId ? fetchFlashscoreMatchStats(fsId, { bypassCache: true }) : Promise.resolve(null),
  ]);

  const freshFsEv =
    (fsId ? fsFeed.events.find((e) => e.externalId === fsId) : undefined) ??
    fsFeed.events.find((e) =>
      areTeamsMatching(match.homeTeam.name, match.awayTeam.name, e.homeName, e.awayName)
    ) ??
    null;

  const freshFbEv =
    fbFeed.events.find((e) => `fonbet-${e.externalId}` === match.id) ??
    fbFeed.events.find((e) =>
      areTeamsMatching(match.homeTeam.name, match.awayTeam.name, e.homeName, e.awayName)
    ) ??
    null;

  let finalSummary = summaryScore;
  let finalStats = freshStats;
  if (!fsId && freshFsEv) {
    const [s2, st2] = await Promise.all([
      fetchFlashscoreMatchSummary(freshFsEv.externalId, { bypassCache: true }),
      fetchFlashscoreMatchStats(freshFsEv.externalId, { bypassCache: true }),
    ]);
    finalSummary = s2;
    finalStats = st2;
  }

  return reconcileWithAlternativeData(match, {
    summaryScore: finalSummary,
    freshStats: finalStats,
    freshFlashscoreEvent: freshFsEv,
    freshFonbetEvent: freshFbEv,
    altBookmakerEvents: [...bbFeed.events, ...oxFeed.events],
  });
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

