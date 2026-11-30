export type MatchStatus = 'live' | 'prematch' | 'finished';
export type MarketSide = 'over' | 'under';

export interface TeamStats {
  name: string;
  shortName: string;
  xgFor90: number;
  xgAgainst90: number;
  goalsFor90: number;
  goalsAgainst90: number;
  shotsOnTarget90: number;
  bigChances90: number;
  ppda: number;
  possessionAvg: number;
  over25Rate: number; // 0..100
  formLast5: Array<'W' | 'D' | 'L'>;
}

export interface LiveTelemetry {
  minute: number;
  homeGoals: number;
  awayGoals: number;
  homeXG: number;
  awayXG: number;
  homeShotsOnTarget: number;
  awayShotsOnTarget: number;
  homeDangerousAttacks: number;
  awayDangerousAttacks: number;
  homeCorners: number;
  awayCorners: number;
  possessionHome: number;
  redCardsHome: number;
  redCardsAway: number;
}

export interface TrendPoint {
  minute: number;
  modelOver25Prob: number;
  marketOver25Implied: number;
  cumulativeXG: number;
  tempoIndex: number;
  goalEvent?: 'home' | 'away';
}

export interface BookmakerTotalLine {
  line: number;
  overOdds: number;
  underOdds: number;
}

export interface BookmakerOddsQuote {
  sourceId: 'fonbet' | 'betboom' | '1xstavka';
  sourceName: string;
  line: number;
  overOdds: number;
  underOdds: number;
}

export interface SourceConnectorStatus {
  id: 'flashscore' | 'fonbet' | 'betboom' | '1xstavka';
  name: string;
  role: string;
  status: 'online' | 'blocked_waf' | 'error';
  httpStatus: number | null;
  latencyMs: number;
  eventsCount: number;
  lastSyncIso: string;
  endpointHost: string;
  note: string;
}

export interface FootballMatch {
  id: string;
  league: string;
  kickoffTime: string;
  status: MatchStatus;
  homeTeam: TeamStats;
  awayTeam: TeamStats;
  live: LiveTelemetry;
  bookmakerLines: BookmakerTotalLine[];
  trendHistory: TrendPoint[];
  weatherNote: string;
  flashscoreId?: string;
  dataOrigin?: string;
  bookmakerQuotes?: BookmakerOddsQuote[];
}

export interface MarketPrediction {
  line: number;
  overProb: number; // 0..100
  underProb: number; // 0..100
  overFairOdds: number;
  underFairOdds: number;
  overBookieOdds: number;
  underBookieOdds: number;
  overValueEdge: number; // %
  underValueEdge: number; // %
  overHistoricalWinRate: number; // %
  underHistoricalWinRate: number; // %
  overPotentialRoi: number; // %
  underPotentialRoi: number; // %
  historicalSampleSize: number;
  bestSide: MarketSide | 'none';
  bestValueEdge: number;
  kellyFraction: number; // % of bankroll
  settledState: 'open' | 'over_won';
  confidence: number; // 0..100
}

export interface GoalBucket {
  goals: number;
  label: string;
  probability: number; // 0..100
}

export interface TopRecommendation {
  marketType: MarketSide;
  line: number;
  label: string;
  probability: number;
  bookmakerOdds: number;
  fairOdds: number;
  valueEdge: number;
  historicalWinRate: number;
  potentialRoi: number;
  historicalSampleSize: number;
  confidence: number;
  kellyFraction: number;
}

export interface FeatureImpact {
  label: string;
  impact: number; // signed percentage points contribution to expected goals
}

export interface MatchAnalysis {
  matchId: string;
  prematchLambdaHome: number;
  prematchLambdaAway: number;
  liveLambdaHome: number;
  liveLambdaAway: number;
  expectedTotalGoals: number;
  dixonColesRho: number;
  liveBlendAlpha: number;
  momentumIndex: number; // 0..100
  goalDistribution: GoalBucket[];
  markets: MarketPrediction[];
  topRecommendation: TopRecommendation | null;
  featureContributions: FeatureImpact[];
}

export interface UserPreferences {
  ownerId: string;
  theme: 'dark' | 'light';
  valueThreshold: number;
  minConfidence: number;
  minRoiThreshold: number;
  backgroundMonitor: boolean;
  pushEnabled: boolean;
}

export interface SavedPick {
  id: string;
  ownerId: string;
  matchId: string;
  matchLabel: string;
  league: string;
  marketType: MarketSide;
  line: number;
  modelProbability: number;
  fairOdds: number;
  bookmakerOdds: number;
  valueEdge: number;
  status: 'active' | 'won' | 'lost' | 'void';
  isLiveSnapshot: boolean;
  minuteAtPick: number;
  scoreAtPick: string;
  createdAtIso: string;
}

export interface SignalAlert {
  id: string;
  ownerId: string;
  matchId: string;
  matchLabel: string;
  marketLabel: string;
  valueEdge: number;
  bookmakerOdds: number;
  modelProbability: number;
  acknowledged: boolean;
  createdAtIso: string;
}
