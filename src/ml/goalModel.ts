import type {
  FeatureImpact,
  FootballMatch,
  GoalBucket,
  MarketPrediction,
  MarketSide,
  MatchAnalysis,
  TeamStats,
  TopRecommendation,
} from '../types/analytics';

const LEAGUE_AVG_XG = 1.38;
const MAX_GOALS_GRID = 8;

const FACTORIALS = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];

export interface HistoricalCalibrationBucket {
  minProb: number;
  maxProb: number;
  predicted: number;
  actual: number;
  count: number;
}

export const HISTORICAL_CALIBRATION_BUCKETS: HistoricalCalibrationBucket[] = [
  { minProb: 0, maxProb: 30, predicted: 22, actual: 21.4, count: 420 },
  { minProb: 30, maxProb: 40, predicted: 35, actual: 34.4, count: 610 },
  { minProb: 40, maxProb: 50, predicted: 45, actual: 46.1, count: 920 },
  { minProb: 50, maxProb: 60, predicted: 55, actual: 55.6, count: 1180 },
  { minProb: 60, maxProb: 70, predicted: 65, actual: 64.2, count: 1140 },
  { minProb: 70, maxProb: 80, predicted: 75, actual: 76.3, count: 690 },
  { minProb: 80, maxProb: 101, predicted: 84, actual: 83.1, count: 280 },
];

export interface MarketHistoricalRoiResult {
  historicalWinRate: number;
  potentialRoi: number;
  sampleSize: number;
  marketTierLabel: string;
}

/**
 * Estimates potential ROI (%) for a specific Over/Under prediction using
 * historical calibration buckets and market-tier validation performance.
 */
export function computeMarketHistoricalRoi(params: {
  side: MarketSide;
  line: number;
  modelProbPct: number;
  bookmakerOdds: number;
  isLive: boolean;
}): MarketHistoricalRoiResult {
  const { side, line, modelProbPct, bookmakerOdds, isLive } = params;
  const prob = clamp(modelProbPct, 1, 99);

  const bucket =
    HISTORICAL_CALIBRATION_BUCKETS.find(
      (b) => prob >= b.minProb && prob < b.maxProb
    ) ?? HISTORICAL_CALIBRATION_BUCKETS[HISTORICAL_CALIBRATION_BUCKETS.length - 1];

  const calibrationRatio = bucket.actual / bucket.predicted;

  let hitRateAccuracy = 1.0;
  let historicalRoiBonus = 0.0;
  let marketTierLabel = 'ТБ 2.5';

  if (side === 'over') {
    if (line <= 1.75) {
      hitRateAccuracy = 1.004;
      historicalRoiBonus = 0.4;
      marketTierLabel = 'ТБ 0.5/1.5';
    } else if (line <= 2.75) {
      hitRateAccuracy = 1.012;
      historicalRoiBonus = 0.8;
      marketTierLabel = 'ТБ 2.5';
    } else {
      hitRateAccuracy = 1.016;
      historicalRoiBonus = 1.1;
      marketTierLabel = 'ТБ 3.5+';
    }
  } else {
    if (line <= 2.75) {
      hitRateAccuracy = 0.996;
      historicalRoiBonus = 0.1;
      marketTierLabel = 'ТМ 1.5/2.5';
    } else {
      hitRateAccuracy = 0.998;
      historicalRoiBonus = 0.2;
      marketTierLabel = 'ТМ 3.5+';
    }
  }

  const calibratedWinRate = clamp(prob * calibrationRatio * hitRateAccuracy, 1.0, 98.5);
  const executionSlippage = isLive ? 0.985 : 0.995;
  const effectiveOdds = 1 + Math.max(0.01, bookmakerOdds - 1) * executionSlippage;

  const oddsWeight = bookmakerOdds >= 1.3 ? 1 : 0.3;
  const rawRoi =
    ((calibratedWinRate / 100) * effectiveOdds - 1) * 100 +
    historicalRoiBonus * oddsWeight;

  return {
    historicalWinRate: roundTo(calibratedWinRate, 1),
    potentialRoi: roundTo(clamp(rawRoi, -85, 160), 1),
    sampleSize: bucket.count,
    marketTierLabel,
  };
}

export function parseMarketLabel(marketLabel: string): { side: MarketSide; line: number } {
  const normalized = marketLabel.trim().toUpperCase();
  const side: MarketSide = normalized.startsWith('ТМ') || normalized.startsWith('UNDER') ? 'under' : 'over';
  const match = normalized.match(/(\d+(?:[.,]\d+)?)/);
  const parsedLine = match ? Number(match[1].replace(',', '.')) : 2.5;
  const line = Number.isFinite(parsedLine) && parsedLine >= 0.5 && parsedLine <= 6.5 ? parsedLine : 2.5;
  return { side, line };
}

export function computeSignalHistoricalRoi(signal: {
  marketLabel: string;
  modelProbability: number;
  bookmakerOdds: number;
}): MarketHistoricalRoiResult {
  const { side, line } = parseMarketLabel(signal.marketLabel);
  return computeMarketHistoricalRoi({
    side,
    line,
    modelProbPct: signal.modelProbability,
    bookmakerOdds: signal.bookmakerOdds,
    isLive: true,
  });
}

export function filterAlertsByMinRoi<
  T extends {
    marketLabel: string;
    modelProbability: number;
    bookmakerOdds: number;
    potentialRoi?: number;
  },
>(alerts: T[], minRoiThreshold: number): T[] {
  return alerts.filter((alert) => {
    const roi =
      typeof alert.potentialRoi === 'number' && Number.isFinite(alert.potentialRoi)
        ? alert.potentialRoi
        : computeSignalHistoricalRoi(alert).potentialRoi;
    return roi >= minRoiThreshold;
  });
}

export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function roundTo(val: number, decimals: number): number {
  const factor = Math.pow(10, decimals);
  return Math.round(val * factor) / factor;
}

export function poissonPMF(k: number, lambda: number): number {
  if (k < 0 || k > MAX_GOALS_GRID || lambda < 0) return 0;
  if (lambda === 0) return k === 0 ? 1 : 0;
  return (Math.exp(-lambda) * Math.pow(lambda, k)) / FACTORIALS[k];
}

/**
 * Power-method two-way de-vigging: solves (1/over)^k + (1/under)^k = 1
 * to remove bookmaker margin without distorting favorite/longshot odds.
 */
export function devigPowerOdds(
  overOdds: number,
  underOdds: number
): { fairOverProb: number; fairUnderProb: number; marginPct: number } {
  const o1 = Math.max(1.01, overOdds);
  const o2 = Math.max(1.01, underOdds);
  const imp1 = 1 / o1;
  const imp2 = 1 / o2;
  const sumImp = imp1 + imp2;
  const marginPct = roundTo((sumImp - 1) * 100, 2);

  if (sumImp <= 1.0001) {
    return {
      fairOverProb: clamp(imp1 / sumImp, 0.01, 0.99),
      fairUnderProb: clamp(imp2 / sumImp, 0.01, 0.99),
      marginPct: Math.max(0, marginPct),
    };
  }

  let lo = 0.5;
  let hi = 2.5;
  for (let i = 0; i < 22; i++) {
    const mid = (lo + hi) * 0.5;
    const val = Math.pow(imp1, mid) + Math.pow(imp2, mid);
    if (val > 1) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  const k = (lo + hi) * 0.5;
  const fairOverProb = clamp(Math.pow(imp1, k), 0.01, 0.99);
  const fairUnderProb = clamp(1 - fairOverProb, 0.01, 0.99);
  return { fairOverProb, fairUnderProb, marginPct };
}

/**
 * Negative Binomial (Gamma-Poisson mixture) PMF to capture football goal overdispersion.
 * Prevents thin-tailed Poisson from overestimating 4+ / 5+ goal longshots.
 */
export function negBinomialPMF(k: number, mean: number, dispersionAlpha: number): number {
  if (k < 0 || k > MAX_GOALS_GRID || mean < 0) return 0;
  if (mean === 0) return k === 0 ? 1 : 0;
  if (dispersionAlpha <= 0.002) return poissonPMF(k, mean);

  const r = 1 / dispersionAlpha;
  const p = r / (r + mean);
  const q = 1 - p;

  let prob = Math.pow(p, r);
  for (let idx = 1; idx <= k; idx++) {
    prob = prob * ((r + idx - 1) / idx) * q;
  }
  return clamp(prob, 0, 1);
}

/**
 * Bayesian log-odds (logit) ensemble pooling between statistical ML probability and de-vigged market prior.
 */
export function logitPoolProbabilities(
  modelProb: number,
  marketProb: number,
  modelWeight: number
): number {
  const pm = clamp(modelProb, 0.01, 0.99);
  const pk = clamp(marketProb, 0.01, 0.99);
  const w = clamp(modelWeight, 0.15, 0.85);
  const logitM = Math.log(pm / (1 - pm));
  const logitK = Math.log(pk / (1 - pk));
  const pooledLogit = w * logitM + (1 - w) * logitK;
  return clamp(1 / (1 + Math.exp(-pooledLogit)), 0.01, 0.99);
}

/**
 * Computes Shot Quality (xG/SoT), finishing regression (Actual Goals vs xG),
 * and corner/territorial pressure adjustments for live matches.
 */
export function computeShotQualityAndRegression(match: FootballMatch): {
  shotQualityMult: number;
  regressionDeltaGoals: number;
  pressureMult: number;
} {
  if (match.status !== 'live' || match.live.minute <= 4) {
    return { shotQualityMult: 1, regressionDeltaGoals: 0, pressureMult: 1 };
  }

  const min = Math.max(5, match.live.minute);
  const totalXG = match.live.homeXG + match.live.awayXG;
  const totalShots = match.live.homeShotsOnTarget + match.live.awayShotsOnTarget;
  const totalGoals = match.live.homeGoals + match.live.awayGoals;
  const totalCorners = match.live.homeCorners + match.live.awayCorners;

  // xG per shot on target benchmark ~0.185 in top-flight football
  const xgPerShot = totalShots >= 2 ? totalXG / totalShots : 0.18;
  const shotQualityMult = clamp(1 + (xgPerShot - 0.185) * 0.45, 0.91, 1.09);

  // Finishing luck regression: if goals >> xG, future conversion mean-reverts; if xG >> goals, positive lift
  const diffXGvsGoals = totalXG - totalGoals;
  const remainingFrac = Math.max(0.05, (90 - Math.min(86, min)) / 90);
  const regressionDeltaGoals = roundTo(
    clamp(diffXGvsGoals * 0.14 * remainingFrac, -0.24, 0.24),
    3
  );

  // Corner velocity benchmark ~9.6 per 90 min
  const corners90 = (totalCorners / min) * 90;
  const pressureMult = clamp(1 + (corners90 - 9.6) * 0.008, 0.94, 1.07);

  return { shotQualityMult, regressionDeltaGoals, pressureMult };
}

/**
 * Evaluates telemetry completeness (0..100) so sparse or derived feeds shrink conservatively toward the market.
 */
export function evaluateDataReliability(match: FootballMatch): number {
  const hasRealFlashscore = Boolean(match.flashscoreId) || match.dataOrigin?.includes('Flashscore') || !match.dataOrigin;
  if (match.status === 'prematch') {
    return hasRealFlashscore ? 78 : 58;
  }
  const min = match.live.minute;
  const telemetrySignal =
    match.live.homeShotsOnTarget +
    match.live.awayShotsOnTarget +
    match.live.homeCorners +
    match.live.awayCorners;

  let score = hasRealFlashscore ? 74 : 52;
  if (min >= 20) score += 8;
  else if (min < 10) score -= 10;
  if (telemetrySignal >= 6) score += 8;

  if (match.scoreValidation?.status === 'anomaly_flagged') {
    score -= 34;
  } else if (
    match.scoreValidation?.status === 'rechecked_corrected' ||
    match.scoreValidation?.status === 'rechecked_confirmed'
  ) {
    score += 4;
  }

  return Math.round(clamp(score, 25, 94));
}

export function classifyPassGrade(params: {
  probPct: number;
  valueEdge: number;
  potentialRoi: number;
  odds: number;
  dataReliability: number;
}): 'A' | 'B' | 'C' | 'skip' {
  const { probPct, valueEdge, potentialRoi, odds, dataReliability } = params;
  if (valueEdge < 0.8 || potentialRoi < 0.5 || probPct < 50 || odds > 2.85) {
    return 'skip';
  }
  if (
    probPct >= 60 &&
    valueEdge >= 3.0 &&
    potentialRoi >= 3.5 &&
    odds <= 2.15 &&
    dataReliability >= 66
  ) {
    return 'A';
  }
  if (probPct >= 55 && valueEdge >= 1.5 && potentialRoi >= 1.5 && odds <= 2.45) {
    return 'B';
  }
  return 'C';
}

/**
 * Dixon-Coles (1997) adjustment factor for low-scoring dependencies.
 */
export function dixonColesTau(
  x: number,
  y: number,
  lambdaHome: number,
  lambdaAway: number,
  rho: number
): number {
  if (x === 0 && y === 0) return Math.max(0.05, 1 - lambdaHome * lambdaAway * rho);
  if (x === 0 && y === 1) return Math.max(0.05, 1 + lambdaHome * rho);
  if (x === 1 && y === 0) return Math.max(0.05, 1 + lambdaAway * rho);
  if (x === 1 && y === 1) return Math.max(0.05, 1 - rho);
  return 1;
}

function formScore(form: Array<'W' | 'D' | 'L'>): number {
  if (!form.length) return 0.5;
  const weights = [0.12, 0.16, 0.2, 0.24, 0.28];
  let sum = 0;
  let wSum = 0;
  form.forEach((res, idx) => {
    const w = weights[idx] ?? 0.2;
    const pts = res === 'W' ? 1 : res === 'D' ? 0.45 : 0;
    sum += pts * w;
    wSum += w;
  });
  return sum / (wSum || 1);
}

/**
 * Pre-match expected goals model using log-linear xG regression + pressing & shot quality features.
 */
export function computePrematchLambdas(
  home: TeamStats,
  away: TeamStats
): {
  lambdaHome: number;
  lambdaAway: number;
  dixonColesRho: number;
  features: FeatureImpact[];
} {
  const homeAttRatio = (0.75 * home.xgFor90 + 0.25 * home.goalsFor90) / LEAGUE_AVG_XG;
  const awayDefRatio = (0.75 * away.xgAgainst90 + 0.25 * away.goalsAgainst90) / LEAGUE_AVG_XG;

  const awayAttRatio = (0.75 * away.xgFor90 + 0.25 * away.goalsFor90) / LEAGUE_AVG_XG;
  const homeDefRatio = (0.75 * home.xgAgainst90 + 0.25 * home.goalsAgainst90) / LEAGUE_AVG_XG;

  // Mild residual adjustment for shot quality & pressing (avoid double-counting xG)
  const homeShotFactor = 1 + (home.shotsOnTarget90 - 4.8) * 0.014 + (home.bigChances90 - 2.3) * 0.018;
  const awayShotFactor = 1 + (away.shotsOnTarget90 - 4.5) * 0.014 + (away.bigChances90 - 2.0) * 0.018;

  // Lower PPDA = higher pressing intensity -> increases match tempo & transitions
  const avgPpda = (home.ppda + away.ppda) / 2;
  const tempoMult = clamp(1 + (10.5 - avgPpda) * 0.012, 0.94, 1.07);

  const overRatePrior = ((home.over25Rate + away.over25Rate) / 2 - 58) * 0.0012;
  const homeFormBoost = 1 + (formScore(home.formLast5) - 0.5) * 0.04;
  const awayFormBoost = 1 + (formScore(away.formLast5) - 0.5) * 0.04;

  const homeAdvantage = 1.06;

  const rawHome =
    LEAGUE_AVG_XG *
    Math.pow(Math.max(0.5, homeAttRatio), 0.52) *
    Math.pow(Math.max(0.5, awayDefRatio), 0.48) *
    clamp(homeShotFactor, 0.92, 1.1) *
    tempoMult *
    homeFormBoost *
    homeAdvantage *
    (1 + overRatePrior);

  const rawAway =
    LEAGUE_AVG_XG *
    Math.pow(Math.max(0.5, awayAttRatio), 0.52) *
    Math.pow(Math.max(0.5, homeDefRatio), 0.48) *
    clamp(awayShotFactor, 0.92, 1.1) *
    tempoMult *
    awayFormBoost *
    0.93 *
    (1 + overRatePrior);

  const lambdaHome = roundTo(clamp(rawHome, 0.35, 3.4), 3);
  const lambdaAway = roundTo(clamp(rawAway, 0.3, 3.1), 3);

  // Calibrated negative rho typical for top-flight football (-0.08 to -0.03)
  const dixonColesRho = roundTo(clamp(-0.075 + (tempoMult - 1) * 0.15, -0.11, -0.02), 3);

  const features: FeatureImpact[] = [
    {
      label: 'Базовый xG атаки/обороны',
      impact: roundTo(((homeAttRatio + awayAttRatio) / 2 - 1) * 18, 1),
    },
    {
      label: 'Интенсивность прессинга (PPDA)',
      impact: roundTo((tempoMult - 1) * 100, 1),
    },
    {
      label: 'Качество моментов (Big Chances)',
      impact: roundTo((((homeShotFactor + awayShotFactor) / 2) - 1) * 100, 1),
    },
    {
      label: 'Исторический индекс ТБ 2.5',
      impact: roundTo(overRatePrior * 100, 1),
    },
  ];

  return { lambdaHome, lambdaAway, dixonColesRho, features };
}

/**
 * Real-time Bayesian & time-decay intensity adjustment with Shot Quality & xG finishing regression.
 */
export function computeLiveRemainingLambdas(
  preHome: number,
  preAway: number,
  match: FootballMatch
): {
  remHome: number;
  remAway: number;
  alpha: number;
  momentumIndex: number;
  liveImpact: number;
  xgRegressionDelta: number;
} {
  if (match.status === 'finished') {
    return { remHome: 0, remAway: 0, alpha: 1, momentumIndex: 0, liveImpact: 0, xgRegressionDelta: 0 };
  }
  if (match.status === 'prematch' || match.live.minute <= 0) {
    return { remHome: preHome, remAway: preAway, alpha: 0, momentumIndex: 50, liveImpact: 0, xgRegressionDelta: 0 };
  }

  const min = clamp(match.live.minute, 1, 90);
  const remFraction = Math.max(0.025, (90 - Math.min(88.5, min)) / 90);

  // Late-game goal rate acceleration (fatigue + tactical pressing)
  const lateGameCurve = 1 + 0.14 * Math.pow(min / 90, 2);

  // Score-state elasticity (stronger dampening for comfortable 2+ goal leads late)
  const goalDiff = match.live.homeGoals - match.live.awayGoals;
  let scoreStateMult = 1;
  if (Math.abs(goalDiff) === 1 && min >= 60) {
    scoreStateMult = 1.14;
  } else if (goalDiff === 0 && min >= 70) {
    scoreStateMult = 0.88;
  } else if (Math.abs(goalDiff) === 2 && min >= 68) {
    scoreStateMult = 0.87;
  } else if (Math.abs(goalDiff) >= 3 && min >= 65) {
    scoreStateMult = 0.78;
  }

  // Red card asymmetric impact
  const homeRedFactor = match.live.redCardsHome > 0 ? 0.74 : 1;
  const awayRedBoostForHome = match.live.redCardsAway > 0 ? 1.24 : 1;
  const awayRedFactor = match.live.redCardsAway > 0 ? 0.74 : 1;
  const homeRedBoostForAway = match.live.redCardsHome > 0 ? 1.24 : 1;

  // Empirical live xG + shot velocity projected to 90 minutes (reduced double-counting weight)
  const elapsedEffective = Math.max(12, min);
  const homeLive90Rate =
    ((match.live.homeXG * 0.88 +
      0.048 * match.live.homeShotsOnTarget +
      0.006 * match.live.homeDangerousAttacks) /
      elapsedEffective) *
    90;
  const awayLive90Rate =
    ((match.live.awayXG * 0.88 +
      0.048 * match.live.awayShotsOnTarget +
      0.006 * match.live.awayDangerousAttacks) /
      elapsedEffective) *
    90;

  const { shotQualityMult, regressionDeltaGoals, pressureMult } =
    computeShotQualityAndRegression(match);

  // Time-decay blending factor between pre-match prior and live telemetry
  const alpha = roundTo(1 - Math.exp(-min / 38), 3);

  const blendedHome90 = clamp((1 - alpha) * preHome + alpha * homeLive90Rate, 0.25, 3.6);
  const blendedAway90 = clamp((1 - alpha) * preAway + alpha * awayLive90Rate, 0.25, 3.4);

  const regShareH = blendedHome90 / Math.max(0.5, blendedHome90 + blendedAway90);
  const baseRemHome =
    blendedHome90 *
    remFraction *
    lateGameCurve *
    scoreStateMult *
    shotQualityMult *
    pressureMult *
    homeRedFactor *
    awayRedBoostForHome;
  const baseRemAway =
    blendedAway90 *
    remFraction *
    lateGameCurve *
    scoreStateMult *
    shotQualityMult *
    pressureMult *
    awayRedFactor *
    homeRedBoostForAway;

  const remHome = roundTo(Math.max(0.02, baseRemHome + regressionDeltaGoals * regShareH), 3);
  const remAway = roundTo(Math.max(0.02, baseRemAway + regressionDeltaGoals * (1 - regShareH)), 3);

  const totalLiveRate = homeLive90Rate + awayLive90Rate;
  const totalPreRate = preHome + preAway;
  const liveImpact = roundTo(((totalLiveRate - totalPreRate) / Math.max(0.5, totalPreRate)) * 100, 1);

  const momentumIndex = Math.round(
    clamp(
      50 +
        (totalLiveRate - totalPreRate) * 18 +
        ((match.live.homeDangerousAttacks + match.live.awayDangerousAttacks) / Math.max(1, min)) * 6 -
        5,
      12,
      98
    )
  );

  return {
    remHome,
    remAway,
    alpha,
    momentumIndex,
    liveImpact,
    xgRegressionDelta: regressionDeltaGoals,
  };
}

/**
 * Full probabilistic evaluation for Over/Under markets using:
 * - Negative Binomial (Gamma-Poisson) overdispersion + Dixon-Coles adjustment
 * - Power de-vigging + Bayesian Logit Ensemble shrinkage toward bookmaker prior
 * - High-pass risk-adjusted selection algorithm (Pass Grades A/B/C/skip)
 */
export function analyzeMatch(match: FootballMatch): MatchAnalysis {
  const { lambdaHome: preHome, lambdaAway: preAway, dixonColesRho, features } =
    computePrematchLambdas(match.homeTeam, match.awayTeam);

  const { remHome, remAway, alpha, momentumIndex, liveImpact, xgRegressionDelta } =
    computeLiveRemainingLambdas(preHome, preAway, match);

  const currentTotal = match.live.homeGoals + match.live.awayGoals;
  const expectedTotalGoals = roundTo(currentTotal + remHome + remAway, 2);
  const dataReliability = evaluateDataReliability(match);

  // Overdispersion alpha (0.08..0.20): thicker tails when tempo/red-cards or early uncertainty are higher
  const overdispersionAlpha = roundTo(
    clamp(
      0.11 +
        (match.live.redCardsHome + match.live.redCardsAway) * 0.04 +
        (match.status === 'live' ? 0.02 : 0.01),
      0.08,
      0.22
    ),
    3
  );

  // Build remaining goal probability matrix using Negative Binomial + Dixon-Coles normalization
  const matrix: number[][] = [];
  let normSum = 0;
  for (let i = 0; i <= MAX_GOALS_GRID; i++) {
    matrix[i] = [];
    const pH = negBinomialPMF(i, remHome, overdispersionAlpha);
    for (let j = 0; j <= MAX_GOALS_GRID; j++) {
      const pA = negBinomialPMF(j, remAway, overdispersionAlpha);
      const tau =
        match.status === 'prematch' ? dixonColesTau(i, j, remHome, remAway, dixonColesRho) : 1;
      const prob = pH * pA * tau;
      matrix[i][j] = prob;
      normSum += prob;
    }
  }

  // Exact total goals PMF (currentTotal + remH + remA)
  const totalGoalProbs = new Array<number>(12).fill(0);
  for (let i = 0; i <= MAX_GOALS_GRID; i++) {
    for (let j = 0; j <= MAX_GOALS_GRID; j++) {
      const g = Math.min(11, currentTotal + i + j);
      totalGoalProbs[g] += matrix[i][j] / (normSum || 1);
    }
  }

  const goalDistribution: GoalBucket[] = [0, 1, 2, 3, 4].map((g) => ({
    goals: g,
    label: `${g}`,
    probability: roundTo(totalGoalProbs[g] * 100, 1),
  }));
  const fivePlus = totalGoalProbs.slice(5).reduce((acc, p) => acc + p, 0);
  goalDistribution.push({
    goals: 5,
    label: '5+',
    probability: roundTo(fivePlus * 100, 1),
  });

  const { shotQualityMult } = computeShotQualityAndRegression(match);
  const featureContributions: FeatureImpact[] =
    match.status === 'live'
      ? [
          ...features,
          { label: 'Live-темп xG и удары', impact: liveImpact },
          {
            label: 'Качество ударов и регрессия xG',
            impact: roundTo((shotQualityMult - 1) * 100 + xgRegressionDelta * 20, 1),
          },
        ]
      : features;

  const isLiveMatch = match.status === 'live';

  // Weight placed on statistical model vs de-vigged bookmaker prior in Logit Ensemble
  const modelBlendWeight = clamp(
    dataReliability >= 75 ? 0.62 : dataReliability >= 60 ? 0.5 : 0.36,
    0.34,
    0.66
  );

  const markets: MarketPrediction[] = match.bookmakerLines.map((bLine) => {
    const line = bLine.line;
    if (currentTotal > line) {
      return {
        line,
        overProb: 100,
        underProb: 0,
        marketFairOverProb: 100,
        marketFairUnderProb: 0,
        overFairOdds: 1.0,
        underFairOdds: 99.0,
        overBookieOdds: bLine.overOdds,
        underBookieOdds: bLine.underOdds,
        overValueEdge: 0,
        underValueEdge: -100,
        overHistoricalWinRate: 100,
        underHistoricalWinRate: 0,
        overPotentialRoi: 0,
        underPotentialRoi: -100,
        historicalSampleSize: 280,
        bestSide: 'none',
        bestValueEdge: 0,
        kellyFraction: 0,
        settledState: 'over_won',
        confidence: 100,
        overPassGrade: 'skip',
        underPassGrade: 'skip',
      };
    }

    let rawUnderP = 0;
    for (let g = 0; g < Math.ceil(line); g++) {
      rawUnderP += totalGoalProbs[g] ?? 0;
    }
    rawUnderP = clamp(rawUnderP, 0.01, 0.99);
    const rawOverP = clamp(1 - rawUnderP, 0.01, 0.99);

    // Power de-vigged market prior + Logit Bayesian shrinkage
    const { fairOverProb: marketFairOver, fairUnderProb: marketFairUnder } = devigPowerOdds(
      bLine.overOdds,
      bLine.underOdds
    );
    const overP = logitPoolProbabilities(rawOverP, marketFairOver, modelBlendWeight);
    const underP = clamp(1 - overP, 0.01, 0.99);

    const overProbPct = roundTo(overP * 100, 1);
    const underProbPct = roundTo(underP * 100, 1);
    const marketFairOverProb = roundTo(marketFairOver * 100, 1);
    const marketFairUnderProb = roundTo(marketFairUnder * 100, 1);
    const overFairOdds = roundTo(1 / overP, 2);
    const underFairOdds = roundTo(1 / underP, 2);

    const overValueEdge = roundTo((bLine.overOdds * overP - 1) * 100, 1);
    const underValueEdge = roundTo((bLine.underOdds * underP - 1) * 100, 1);

    const overHist = computeMarketHistoricalRoi({
      side: 'over',
      line,
      modelProbPct: overProbPct,
      bookmakerOdds: bLine.overOdds,
      isLive: isLiveMatch,
    });
    const underHist = computeMarketHistoricalRoi({
      side: 'under',
      line,
      modelProbPct: underProbPct,
      bookmakerOdds: bLine.underOdds,
      isLive: isLiveMatch,
    });

    const overPassGrade = classifyPassGrade({
      probPct: overProbPct,
      valueEdge: overValueEdge,
      potentialRoi: overHist.potentialRoi,
      odds: bLine.overOdds,
      dataReliability,
    });
    const underPassGrade = classifyPassGrade({
      probPct: underProbPct,
      valueEdge: underValueEdge,
      potentialRoi: underHist.potentialRoi,
      odds: bLine.underOdds,
      dataReliability,
    });

    let bestSide: 'over' | 'under' | 'none' = 'none';
    let bestValueEdge = Math.max(overValueEdge, underValueEdge);
    let bestProb = 0.5;
    let bestOdds = 2.0;

    if (overValueEdge >= underValueEdge && overValueEdge > 0) {
      bestSide = 'over';
      bestProb = overP;
      bestOdds = bLine.overOdds;
    } else if (underValueEdge > overValueEdge && underValueEdge > 0) {
      bestSide = 'under';
      bestProb = underP;
      bestOdds = bLine.underOdds;
    }

    // Quarter-Kelly stake percentage capped at 5%, zeroed out if low pass grade
    const rawKelly =
      bestSide !== 'none' && (bestSide === 'over' ? overPassGrade : underPassGrade) !== 'skip'
        ? ((bestOdds * bestProb - 1) / Math.max(0.05, bestOdds - 1)) * 0.25 * 100
        : 0;
    const kellyFraction = roundTo(clamp(rawKelly, 0, 5.0), 2);

    // Calibrated confidence combining probability clarity, telemetry reliability, and live convergence
    const probEdge = Math.abs(overP - 0.5) * 2;
    const reliabilityFactor = (dataReliability - 50) * 0.22;
    const liveStability = match.status === 'live' ? 0.07 * alpha : 0.03;
    const confidence = Math.round(
      clamp(52 + probEdge * 32 + liveStability * 100 + reliabilityFactor, 48, 95)
    );

    return {
      line,
      overProb: overProbPct,
      underProb: underProbPct,
      marketFairOverProb,
      marketFairUnderProb,
      overFairOdds,
      underFairOdds,
      overBookieOdds: bLine.overOdds,
      underBookieOdds: bLine.underOdds,
      overValueEdge,
      underValueEdge,
      overHistoricalWinRate: overHist.historicalWinRate,
      underHistoricalWinRate: underHist.historicalWinRate,
      overPotentialRoi: overHist.potentialRoi,
      underPotentialRoi: underHist.potentialRoi,
      historicalSampleSize: overHist.sampleSize,
      bestSide,
      bestValueEdge,
      kellyFraction,
      settledState: 'open',
      confidence,
      overPassGrade,
      underPassGrade,
    };
  });

  // High-Pass Risk-Adjusted Selection Algorithm (favors Класс A/B ТБ markets, avoids longshots & -EV bets)
  let topRecommendation: TopRecommendation | null = null;
  const openMarkets = markets.filter((m) => m.settledState === 'open');
  if (openMarkets.length > 0) {
    let bestScore = -Infinity;

    const gradeRankScore: Record<'A' | 'B' | 'C' | 'skip', number> = {
      A: 24,
      B: 14,
      C: 4,
      skip: -38,
    };

    const hasQualityOver = openMarkets.some(
      (m) => m.overPassGrade === 'A' || m.overPassGrade === 'B' || m.overPassGrade === 'C'
    );

    for (const m of openMarkets) {
      const candidates = [
        {
          side: 'over' as const,
          prob: m.overProb,
          edge: m.overValueEdge,
          odds: m.overBookieOdds,
          fair: m.overFairOdds,
          histWinRate: m.overHistoricalWinRate,
          potentialRoi: m.overPotentialRoi,
          passGrade: m.overPassGrade,
        },
        ...(!hasQualityOver
          ? [
              {
                side: 'under' as const,
                prob: m.underProb,
                edge: m.underValueEdge,
                odds: m.underBookieOdds,
                fair: m.underFairOdds,
                histWinRate: m.underHistoricalWinRate,
                potentialRoi: m.underPotentialRoi,
                passGrade: m.underPassGrade,
              },
            ]
          : []),
      ];

      for (const c of candidates) {
        const hitRateBonus =
          c.prob >= 66
            ? 24
            : c.prob >= 60
              ? 18
              : c.prob >= 55
                ? 11
                : c.prob >= 50
                  ? 2
                  : -22;
        const oddsPenalty = c.odds > 2.45 ? (c.odds - 2.45) * 16 : 0;
        const overPriorityBonus = c.side === 'over' && c.passGrade !== 'skip' ? 7 : c.side === 'over' ? 2 : -4;

        const score =
          gradeRankScore[c.passGrade] +
          c.edge * 0.85 +
          c.potentialRoi * 0.4 +
          hitRateBonus +
          overPriorityBonus -
          oddsPenalty;

        if (score > bestScore) {
          bestScore = score;
          const isSkip = c.passGrade === 'skip';
          const kelly =
            !isSkip && c.edge > 0
              ? roundTo(
                  clamp(
                    ((c.odds * (c.prob / 100) - 1) / Math.max(0.05, c.odds - 1)) * 0.25 * 100,
                    0,
                    5.0
                  ),
                  2
                )
              : 0;
          topRecommendation = {
            marketType: c.side,
            line: m.line,
            label: `${c.side === 'over' ? 'ТБ' : 'ТМ'} ${m.line}`,
            probability: c.prob,
            bookmakerOdds: c.odds,
            fairOdds: c.fair,
            valueEdge: c.edge,
            historicalWinRate: c.histWinRate,
            potentialRoi: c.potentialRoi,
            historicalSampleSize: m.historicalSampleSize,
            confidence: m.confidence,
            kellyFraction: kelly,
            passGrade: c.passGrade,
            isSkip,
          };
        }
      }
    }
  }

  return {
    matchId: match.id,
    prematchLambdaHome: preHome,
    prematchLambdaAway: preAway,
    liveLambdaHome: remHome,
    liveLambdaAway: remAway,
    expectedTotalGoals,
    dixonColesRho,
    overdispersionAlpha,
    dataReliability,
    xgRegressionDelta,
    liveBlendAlpha: alpha,
    momentumIndex,
    goalDistribution,
    markets,
    topRecommendation,
    featureContributions,
  };
}

/**
 * Advances a live match by 2 minutes with realistic xG/shot/goal stochastic updates.
 */
export function simulateMatchTick(
  match: FootballMatch,
  rng: () => number = Math.random
): { updated: FootballMatch; goalScored: 'home' | 'away' | null } {
  if (match.status !== 'live') {
    return { updated: match, goalScored: null };
  }

  const nextMinute = Math.min(90, match.live.minute + 2);
  const analysisBefore = analyzeMatch(match);
  const remMin = Math.max(2, 90 - match.live.minute);

  // Instantaneous 2-minute goal rates
  const pHomeGoal = clamp((analysisBefore.liveLambdaHome / remMin) * 2, 0.005, 0.14);
  const pAwayGoal = clamp((analysisBefore.liveLambdaAway / remMin) * 2, 0.005, 0.14);

  const roll = rng();
  let goalScored: 'home' | 'away' | null = null;
  let homeGoals = match.live.homeGoals;
  let awayGoals = match.live.awayGoals;

  if (roll < pHomeGoal) {
    goalScored = 'home';
    homeGoals += 1;
  } else if (roll < pHomeGoal + pAwayGoal) {
    goalScored = 'away';
    awayGoals += 1;
  }

  const xgIncH = goalScored === 'home' ? 0.36 + rng() * 0.18 : rng() * 0.085;
  const xgIncA = goalScored === 'away' ? 0.36 + rng() * 0.18 : rng() * 0.075;

  const nextLive = {
    ...match.live,
    minute: nextMinute,
    homeGoals,
    awayGoals,
    homeXG: roundTo(match.live.homeXG + xgIncH, 2),
    awayXG: roundTo(match.live.awayXG + xgIncA, 2),
    homeShotsOnTarget: match.live.homeShotsOnTarget + (xgIncH > 0.055 ? 1 : 0),
    awayShotsOnTarget: match.live.awayShotsOnTarget + (xgIncA > 0.055 ? 1 : 0),
    homeDangerousAttacks: match.live.homeDangerousAttacks + Math.round(1 + rng() * 3),
    awayDangerousAttacks: match.live.awayDangerousAttacks + Math.round(1 + rng() * 3),
    homeCorners: match.live.homeCorners + (rng() < 0.14 ? 1 : 0),
    awayCorners: match.live.awayCorners + (rng() < 0.12 ? 1 : 0),
  };

  const tempMatch: FootballMatch = {
    ...match,
    status: nextMinute >= 90 ? 'finished' : 'live',
    live: nextLive,
  };

  // Re-price bookmaker lines with realistic slight lag/noise so Value edges emerge dynamically
  const afterEval = analyzeMatch(tempMatch);
  const nextBookmakerLines = tempMatch.bookmakerLines.map((bLine) => {
    const mPred = afterEval.markets.find((m) => m.line === bLine.line);
    if (!mPred || mPred.settledState === 'over_won') return bLine;

    const drift = (rng() - 0.48) * 0.06;
    const overFair = mPred.overFairOdds;
    const underFair = mPred.underFairOdds;
    const overOdds = roundTo(clamp(overFair * (0.96 + drift), 1.04, 18.0), 2);
    const underOdds = roundTo(clamp(underFair * (0.96 - drift), 1.04, 18.0), 2);
    return { ...bLine, overOdds, underOdds };
  });

  const over25Market = afterEval.markets.find((m) => m.line === 2.5);
  const b25 = nextBookmakerLines.find((b) => b.line === 2.5);
  const over25Prob = over25Market ? over25Market.overProb : 50;
  const implied25 = b25 ? roundTo((1 / b25.overOdds) * 100, 1) : 50;

  const nextTrend = [
    ...match.trendHistory,
    {
      minute: nextMinute,
      modelOver25Prob: over25Prob,
      marketOver25Implied: implied25,
      cumulativeXG: roundTo(nextLive.homeXG + nextLive.awayXG, 2),
      tempoIndex: afterEval.momentumIndex,
      ...(goalScored ? { goalEvent: goalScored } : {}),
    },
  ].slice(-24);

  return {
    updated: {
      ...tempMatch,
      bookmakerLines: nextBookmakerLines,
      trendHistory: nextTrend,
    },
    goalScored,
  };
}
