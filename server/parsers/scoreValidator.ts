export type ScoreValidationStatus =
  | 'verified'
  | 'rechecked_confirmed'
  | 'rechecked_corrected'
  | 'anomaly_flagged'
  | 'unverified';

export interface ScoreValidationInfo {
  status: ScoreValidationStatus;
  pValue: number;
  checkedSources: string[];
  reason?: string;
  originalScore?: string;
  checkedAtIso: string;
  recheckTriggered: boolean;
}

export interface ScoreStatsValidationInput {
  status: 'live' | 'prematch' | 'finished';
  minute: number;
  homeGoals: number;
  awayGoals: number;
  homeXG: number;
  awayXG: number;
  homeShotsOnTarget: number;
  awayShotsOnTarget: number;
  hasRealXGStats?: boolean;
  hasRealShotsStats?: boolean;
  crossSourceMismatch?: boolean;
}

export interface ScoreStatsCheckResult {
  isAnomalous: boolean;
  pValue: number;
  reason?: string;
  severity: 'none' | 'warning' | 'critical';
}

export interface FlashscoreSummaryScore {
  homeGoals: number;
  awayGoals: number;
  goalCount: number;
}

/**
 * Computes Poisson upper-tail probability P(X >= k | lambda) safely for k >= 0.
 */
export function poissonUpperTail(k: number, lambda: number): number {
  if (k <= 0) return 1;
  const safeLambda = Math.max(0.01, lambda);
  let term = Math.exp(-safeLambda);
  let cdf = term;
  for (let i = 1; i < k; i++) {
    term = (term * safeLambda) / i;
    cdf += term;
  }
  return Math.max(0, Math.min(1, 1 - cdf));
}

/**
 * Validates whether an observed score is mathematically plausible given accumulated xG,
 * shots on target, match minute, and cross-source consistency.
 */
export function validateScoreVsStats(
  input: ScoreStatsValidationInput
): ScoreStatsCheckResult {
  const {
    status,
    minute,
    homeGoals,
    awayGoals,
    homeXG,
    awayXG,
    homeShotsOnTarget,
    awayShotsOnTarget,
    hasRealXGStats = false,
    hasRealShotsStats = false,
    crossSourceMismatch = false,
  } = input;

  const totalGoals = homeGoals + awayGoals;

  if (status === 'prematch' && totalGoals > 0) {
    return {
      isAnomalous: true,
      pValue: 0,
      severity: 'critical',
      reason: `Прематч-событие содержит ненулевой счёт ${homeGoals}:${awayGoals}`,
    };
  }

  if (status === 'prematch' || totalGoals === 0) {
    return {
      isAnomalous: Boolean(crossSourceMismatch),
      pValue: 1,
      severity: crossSourceMismatch ? 'warning' : 'none',
      reason: crossSourceMismatch
        ? 'Расхождение счёта между букмекером и статистическим фидом'
        : undefined,
    };
  }

  // Real shots-on-target impossibility check (allow at most +1 goal tolerance for an own goal)
  if (hasRealShotsStats) {
    const homeImpossible = homeGoals >= 2 && homeGoals > homeShotsOnTarget + 1;
    const awayImpossible = awayGoals >= 2 && awayGoals > awayShotsOnTarget + 1;
    const totalShots = homeShotsOnTarget + awayShotsOnTarget;
    const totalImpossible = totalGoals >= 3 && totalGoals > totalShots + 1;
    if (homeImpossible || awayImpossible || totalImpossible) {
      const pTotal = poissonUpperTail(totalGoals, Math.max(0.15, homeXG + awayXG));
      return {
        isAnomalous: true,
        pValue: Number(pTotal.toFixed(6)),
        severity: 'critical',
        reason: `Счёт ${homeGoals}:${awayGoals} противоречит ударам в створ (${homeShotsOnTarget}:${awayShotsOnTarget})`,
      };
    }
  }

  const totalXG = Math.max(0.15, homeXG + awayXG);
  const effHomeXG = Math.max(0.10, homeXG);
  const effAwayXG = Math.max(0.10, awayXG);

  const pTotal = poissonUpperTail(totalGoals, totalXG);
  const pHome = homeGoals > 0 ? poissonUpperTail(homeGoals, effHomeXG) : 1;
  const pAway = awayGoals > 0 ? poissonUpperTail(awayGoals, effAwayXG) : 1;
  const pValue = Math.min(pTotal, pHome, pAway);

  // When Flashscore real xG is present we can be strict; when using fallback xG, still catch clear spikes like 5:0 on 0.5 xG
  const totalThreshold = hasRealXGStats ? 0.005 : 0.003;
  const sideThreshold = hasRealXGStats ? 0.003 : 0.002;

  const isTotalExtreme = totalGoals >= 3 && pTotal < totalThreshold;
  const isHomeExtreme = homeGoals >= 3 && pHome < sideThreshold;
  const isAwayExtreme = awayGoals >= 3 && pAway < sideThreshold;
  const isEarlyBurst = minute > 0 && minute <= 10 && totalGoals >= 4 && !hasRealXGStats;

  if (isTotalExtreme || isHomeExtreme || isAwayExtreme || isEarlyBurst) {
    const pct = (pValue * 100).toFixed(pValue < 0.001 ? 3 : 2);
    return {
      isAnomalous: true,
      pValue: Number(pValue.toFixed(6)),
      severity: 'critical',
      reason: `Счёт ${homeGoals}:${awayGoals} математически маловероятен при xG ${(homeXG + awayXG).toFixed(2)} (P = ${pct}%)`,
    };
  }

  if (crossSourceMismatch) {
    return {
      isAnomalous: true,
      pValue: Number(pValue.toFixed(6)),
      severity: 'warning',
      reason: `Расхождение счёта между Фонбет и Flashscore при xG ${(homeXG + awayXG).toFixed(2)}`,
    };
  }

  return {
    isAnomalous: false,
    pValue: Number(pValue.toFixed(6)),
    severity: 'none',
  };
}

/**
 * Parses Flashscore df_sui_1_<id> match summary feed to extract verified regular/ET goals,
 * ignoring post-match penalty shootouts.
 */
export function parseFlashscoreSummaryScore(rawSummary: string): FlashscoreSummaryScore | null {
  if (!rawSummary || rawSummary.length < 15) return null;

  const blocks = rawSummary.split('~');
  let periodHome = 0;
  let periodAway = 0;
  let foundPeriodScores = false;
  let incidentHome = 0;
  let incidentAway = 0;
  let goalIncidents = 0;
  let inPenaltyShootout = false;

  for (const block of blocks) {
    if (!block) continue;
    const kv: Record<string, string> = {};
    for (const part of block.split('¬')) {
      const sep = part.indexOf('÷');
      if (sep > 0) {
        kv[part.slice(0, sep)] = part.slice(sep + 1);
      }
    }

    if (kv['AC']) {
      const periodLower = kv['AC'].toLowerCase();
      inPenaltyShootout = periodLower.includes('penalt') || periodLower.includes('пенальт');
      if (!inPenaltyShootout && kv['IG'] !== undefined && kv['IH'] !== undefined) {
        const ig = Number.parseInt(kv['IG'], 10);
        const ih = Number.parseInt(kv['IH'], 10);
        if (Number.isFinite(ig) && Number.isFinite(ih)) {
          periodHome += ig;
          periodAway += ih;
          foundPeriodScores = true;
        }
      }
      continue;
    }

    if (inPenaltyShootout) continue;

    const ik = (kv['IK'] ?? '').toLowerCase();
    if (ik === 'goal' || ik === 'own goal' || ik === 'penalty' || ik === 'гол' || ik === 'автогол' || ik === 'пенальти') {
      goalIncidents++;
      if (kv['IA'] === '1') incidentHome++;
      else if (kv['IA'] === '2') incidentAway++;
    }
  }

  if (foundPeriodScores) {
    return {
      homeGoals: periodHome,
      awayGoals: periodAway,
      goalCount: Math.max(goalIncidents, periodHome + periodAway),
    };
  }

  if (goalIncidents > 0) {
    return {
      homeGoals: incidentHome,
      awayGoals: incidentAway,
      goalCount: goalIncidents,
    };
  }

  return null;
}

export interface XgGapMetrics {
  actualGoals: number;
  expectedXG: number;
  gap: number;
  absGap: number;
  direction: 'over' | 'under' | 'balanced';
  severity: 'normal' | 'elevated' | 'anomalous';
  halfBarPct: number; // 0..50 (% of centered track width)
}

export interface LeagueXgGapBaseline {
  leagueKey: string;
  leagueLabel: string;
  historicalMeanFull: number; // 90-min historical mean (Goals - xG)
  historicalStdFull: number;  // 90-min historical std dev of (Goals - xG)
}

export interface LeagueXgGapComparison {
  xgGap: XgGapMetrics;
  leagueLabel: string;
  leagueHistoricalMeanFull: number;
  leagueMeanAtMinute: number;
  leagueStdAtMinute: number;
  deviationFromLeagueMean: number;
  zScore: number;
  anomalyLevel: 'normal' | 'elevated' | 'critical';
  isCriticallyAnomalous: boolean;
  leagueMeanMarkerPct: number; // 0..100 position on centered track
}

const LEAGUE_XG_GAP_BASELINES: Array<{
  match: (normalizedLeague: string) => boolean;
  baseline: LeagueXgGapBaseline;
}> = [
  {
    match: (l) => (l.includes('герман') && l.includes('бундеслиг')) || (l.includes('bundesliga') && l.includes('german')),
    baseline: {
      leagueKey: 'bundesliga',
      leagueLabel: 'Бундеслига',
      historicalMeanFull: 0.09,
      historicalStdFull: 0.84,
    },
  },
  {
    match: (l) => l.includes('эредивизи') || l.includes('eredivisie'),
    baseline: {
      leagueKey: 'eredivisie',
      leagueLabel: 'Эредивизи',
      historicalMeanFull: 0.11,
      historicalStdFull: 0.90,
    },
  },
  {
    match: (l) =>
      l.includes('апл') ||
      (l.includes('англи') && l.includes('премьер')) ||
      (l.includes('england') && l.includes('premier')),
    baseline: {
      leagueKey: 'epl',
      leagueLabel: 'АПЛ',
      historicalMeanFull: 0.06,
      historicalStdFull: 0.79,
    },
  },
  {
    match: (l) =>
      (l.includes('франц') && l.includes('лига 1')) ||
      (l.includes('france') && l.includes('ligue 1')),
    baseline: {
      leagueKey: 'ligue1',
      leagueLabel: 'Лига 1',
      historicalMeanFull: 0.04,
      historicalStdFull: 0.77,
    },
  },
  {
    match: (l) =>
      (l.includes('испан') && (l.includes('ла лига') || l.includes('примера'))) ||
      (l.includes('spain') && l.includes('laliga')),
    baseline: {
      leagueKey: 'laliga',
      leagueLabel: 'Ла Лига',
      historicalMeanFull: -0.02,
      historicalStdFull: 0.73,
    },
  },
  {
    match: (l) =>
      (l.includes('итал') && (l.includes('серия a') || l.includes('серия а'))) ||
      (l.includes('italy') && l.includes('serie a')),
    baseline: {
      leagueKey: 'seriea',
      leagueLabel: 'Серия А',
      historicalMeanFull: -0.03,
      historicalStdFull: 0.72,
    },
  },
  {
    match: (l) =>
      l.includes('рпл') ||
      (l.includes('росс') && (l.includes('премьер') || l.includes('первая') || l.includes('фнл'))) ||
      l.includes('russia: premier'),
    baseline: {
      leagueKey: 'rpl',
      leagueLabel: 'РПЛ / Россия',
      historicalMeanFull: -0.03,
      historicalStdFull: 0.74,
    },
  },
  {
    match: (l) =>
      l.includes('лига чемпионов') ||
      l.includes('лига европы') ||
      l.includes('лига конференций') ||
      l.includes('champions league') ||
      l.includes('europa league') ||
      l.includes('uefa'),
    baseline: {
      leagueKey: 'uefa',
      leagueLabel: 'Еврокубки',
      historicalMeanFull: 0.07,
      historicalStdFull: 0.82,
    },
  },
  {
    match: (l) =>
      /(^|[\s.·:/-])(бразил|аргентин|чемпионшип|championship|австри|швейцар|норвег|швец|дани[яи]|denmark|sweden|norway|austria|switzerland|brazil|argentina)/i.test(
        l
      ),
    baseline: {
      leagueKey: 'open_tier',
      leagueLabel: 'Результативная лига',
      historicalMeanFull: 0.05,
      historicalStdFull: 0.85,
    },
  },
];

const DEFAULT_LEAGUE_XG_BASELINE: LeagueXgGapBaseline = {
  leagueKey: 'global_avg',
  leagueLabel: 'Средняя по лигам',
  historicalMeanFull: 0.03,
  historicalStdFull: 0.80,
};

/**
 * Returns the historical full-match mean and dispersion of (Goals - xG) for a given league.
 */
export function getLeagueHistoricalXgGap(league?: string): LeagueXgGapBaseline {
  const normalized = (league ?? '').trim().toLowerCase();
  if (!normalized) return DEFAULT_LEAGUE_XG_BASELINE;

  for (const entry of LEAGUE_XG_GAP_BASELINES) {
    if (entry.match(normalized)) {
      return entry.baseline;
    }
  }

  return {
    ...DEFAULT_LEAGUE_XG_BASELINE,
    leagueLabel: league && league.length <= 26 ? league : DEFAULT_LEAGUE_XG_BASELINE.leagueLabel,
  };
}

/**
 * Computes the signed "xG-разрыв" (actual goals minus cumulative xG) and visual severity
 * to surface anomalous scorelines for rapid verification.
 */
export function computeXgGap(params: {
  homeGoals: number;
  awayGoals: number;
  homeXG: number;
  awayXG: number;
  scoreValidationStatus?: ScoreValidationStatus;
}): XgGapMetrics {
  const actualGoals = Math.max(0, params.homeGoals + params.awayGoals);
  const expectedXG = Math.max(0, Number((params.homeXG + params.awayXG).toFixed(2)));
  const gap = Number((actualGoals - expectedXG).toFixed(2));
  const absGap = Math.abs(gap);

  const direction: XgGapMetrics['direction'] =
    gap >= 0.15 ? 'over' : gap <= -0.15 ? 'under' : 'balanced';

  const isFlagged = params.scoreValidationStatus === 'anomaly_flagged';
  const severity: XgGapMetrics['severity'] =
    isFlagged || gap >= 2.0
      ? 'anomalous'
      : absGap >= 1.1
        ? 'elevated'
        : 'normal';

  // Clamp scale at +/- 3.5 goals for a full half-track (50%)
  const halfBarPct = Math.min(50, Math.round((absGap / 3.5) * 50));

  return {
    actualGoals,
    expectedXG,
    gap,
    absGap,
    direction,
    severity,
    halfBarPct,
  };
}

/**
 * Compares live/finished match xG-gap against the historical average for the specific league
 * (scaled to the elapsed match minute) to highlight critically anomalous matches.
 */
export function compareXgGapWithLeagueBaseline(params: {
  league?: string;
  status: 'live' | 'prematch' | 'finished';
  minute: number;
  homeGoals: number;
  awayGoals: number;
  homeXG: number;
  awayXG: number;
  scoreValidationStatus?: ScoreValidationStatus;
}): LeagueXgGapComparison {
  const baseline = getLeagueHistoricalXgGap(params.league);
  const xgGap = computeXgGap({
    homeGoals: params.homeGoals,
    awayGoals: params.awayGoals,
    homeXG: params.homeXG,
    awayXG: params.awayXG,
    scoreValidationStatus: params.scoreValidationStatus,
  });

  if (params.status === 'prematch') {
    const markerPct = Math.max(
      4,
      Math.min(96, 50 + (baseline.historicalMeanFull / 3.5) * 50)
    );
    return {
      xgGap,
      leagueLabel: baseline.leagueLabel,
      leagueHistoricalMeanFull: baseline.historicalMeanFull,
      leagueMeanAtMinute: 0,
      leagueStdAtMinute: baseline.historicalStdFull,
      deviationFromLeagueMean: 0,
      zScore: 0,
      anomalyLevel: 'normal',
      isCriticallyAnomalous: false,
      leagueMeanMarkerPct: Number(markerPct.toFixed(1)),
    };
  }

  const effectiveMinute = params.status === 'finished' ? 90 : Math.max(12, Math.min(90, params.minute || 45));
  const elapsedFrac = Math.max(0.15, Math.min(1, effectiveMinute / 90));

  const leagueMeanAtMinute = Number((baseline.historicalMeanFull * elapsedFrac).toFixed(2));
  const leagueStdAtMinute = Number(
    Math.max(0.28, baseline.historicalStdFull * Math.sqrt(elapsedFrac)).toFixed(2)
  );

  const deviationFromLeagueMean = Number((xgGap.gap - leagueMeanAtMinute).toFixed(2));
  const zScore = Number((deviationFromLeagueMean / leagueStdAtMinute).toFixed(2));

  const isFlagged = params.scoreValidationStatus === 'anomaly_flagged';
  const isCriticalPositiveSpike = deviationFromLeagueMean >= 1.85 && zScore >= 2.3;
  const isCriticalNegativeDrought = deviationFromLeagueMean <= -3.2 && zScore <= -3.8;
  const isCriticallyAnomalous =
    isFlagged || isCriticalPositiveSpike || isCriticalNegativeDrought;

  const anomalyLevel: LeagueXgGapComparison['anomalyLevel'] = isCriticallyAnomalous
    ? 'critical'
    : Math.abs(zScore) >= 1.45 || xgGap.severity === 'elevated'
      ? 'elevated'
      : 'normal';

  const leagueMeanMarkerPct = Number(
    Math.max(4, Math.min(96, 50 + (leagueMeanAtMinute / 3.5) * 50)).toFixed(1)
  );

  return {
    xgGap,
    leagueLabel: baseline.leagueLabel,
    leagueHistoricalMeanFull: baseline.historicalMeanFull,
    leagueMeanAtMinute,
    leagueStdAtMinute,
    deviationFromLeagueMean,
    zScore,
    anomalyLevel,
    isCriticallyAnomalous,
    leagueMeanMarkerPct,
  };
}


