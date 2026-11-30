export type SourceId = 'flashscore' | 'fonbet' | 'betboom' | '1xstavka';

export type ConnectorState = 'online' | 'blocked_waf' | 'error';

export interface SourceConnectorStatus {
  id: SourceId;
  name: string;
  role: string;
  status: ConnectorState;
  httpStatus: number | null;
  latencyMs: number;
  eventsCount: number;
  lastSyncIso: string;
  endpointHost: string;
  note: string;
}

export interface ParsedTotalLine {
  line: number;
  overOdds: number;
  underOdds: number;
}

export interface ParsedLiveStats {
  possessionHome?: number;
  shotsOnTargetHome?: number;
  shotsOnTargetAway?: number;
  totalShotsHome?: number;
  totalShotsAway?: number;
  cornersHome?: number;
  cornersAway?: number;
  xgHome?: number;
  xgAway?: number;
  dangerousAttacksHome?: number;
  dangerousAttacksAway?: number;
}

export interface ParsedMatchEvent {
  source: SourceId;
  externalId: string;
  league: string;
  homeName: string;
  awayName: string;
  status: 'live' | 'prematch' | 'finished';
  minute: number;
  homeGoals: number;
  awayGoals: number;
  startTimeEpochSec: number;
  totals: ParsedTotalLine[];
  stats?: ParsedLiveStats;
}

export interface ParserFetchResult {
  status: SourceConnectorStatus;
  events: ParsedMatchEvent[];
}
