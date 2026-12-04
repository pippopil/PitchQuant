import React from 'react';
import {
  compareXgGapWithLeagueBaseline,
  type ScoreValidationStatus,
} from '../../server/parsers/scoreValidator';

interface XgGapBarProps {
  league?: string;
  minute?: number;
  status: 'live' | 'prematch' | 'finished';
  homeGoals: number;
  awayGoals: number;
  homeXG: number;
  awayXG: number;
  validationStatus?: ScoreValidationStatus;
  compact?: boolean;
}

const formatSigned = (value: number, decimals = 2) =>
  value > 0 ? `+${value.toFixed(decimals)}` : value.toFixed(decimals);

export const XgGapBar: React.FC<XgGapBarProps> = ({
  league,
  minute = 45,
  status,
  homeGoals,
  awayGoals,
  homeXG,
  awayXG,
  validationStatus,
  compact = true,
}) => {
  const comparison = compareXgGapWithLeagueBaseline({
    league,
    status,
    minute,
    homeGoals,
    awayGoals,
    homeXG,
    awayXG,
    scoreValidationStatus: validationStatus,
  });

  if (status === 'prematch') {
    return (
      <div className="mt-2 flex items-center justify-between gap-2 text-[10px] font-mono tabular-nums text-slate-400 dark:text-slate-500">
        <span>xG-разрыв</span>
        <div className="flex-1 h-1 rounded-full bg-slate-100 dark:bg-slate-800/80 relative overflow-hidden">
          <span className="absolute left-1/2 top-0 bottom-0 w-px bg-slate-300 dark:bg-slate-700" />
        </div>
        <span>
          Прематч · ср. {comparison.leagueLabel} {formatSigned(comparison.leagueHistoricalMeanFull)}
        </span>
      </div>
    );
  }

  const { xgGap, leagueLabel, leagueMeanAtMinute, leagueHistoricalMeanFull, deviationFromLeagueMean, zScore, anomalyLevel, isCriticallyAnomalous, leagueMeanMarkerPct } =
    comparison;

  const signedGap = formatSigned(xgGap.gap);
  const signedLeagueMean = formatSigned(leagueMeanAtMinute);
  const signedFullMean = formatSigned(leagueHistoricalMeanFull);
  const signedDev = formatSigned(deviationFromLeagueMean);
  const signedZ = formatSigned(zScore, 1);

  const fillColorClass = isCriticallyAnomalous
    ? 'bg-rose-500'
    : anomalyLevel === 'elevated'
      ? xgGap.direction === 'under'
        ? 'bg-sky-500'
        : 'bg-amber-500'
      : xgGap.direction === 'under'
        ? 'bg-sky-400/80'
        : 'bg-emerald-500/80';

  const valueColorClass = isCriticallyAnomalous
    ? 'text-rose-600 dark:text-rose-400 font-semibold'
    : anomalyLevel === 'elevated'
      ? xgGap.direction === 'under'
        ? 'text-sky-600 dark:text-sky-400'
        : 'text-amber-600 dark:text-amber-400'
      : 'text-slate-500 dark:text-slate-400';

  const tooltip = `Факт голов: ${xgGap.actualGoals}, xG: ${xgGap.expectedXG.toFixed(2)}, разрыв: ${signedGap} · Ист. ср. лиги (${leagueLabel}): ${signedLeagueMean} (90′: ${signedFullMean}) · Откл.: ${signedDev} (${signedZ}σ)`;

  return (
    <div className={compact ? 'mt-2 space-y-1' : 'space-y-1.5'} title={tooltip}>
      <div className="flex items-center justify-between gap-2 text-[10px] font-mono tabular-nums">
        <span className="text-slate-500 dark:text-slate-400 shrink-0">xG-разрыв</span>

        <div
          aria-label={`Разрыв счёта и xG ${signedGap}, среднее лиги ${leagueLabel} ${signedLeagueMean}`}
          className="flex-1 h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 relative overflow-hidden"
        >
          {/* Center zero axis */}
          <span className="absolute left-1/2 top-0 bottom-0 w-px bg-slate-300 dark:bg-slate-600 z-10" />
          {/* League historical mean baseline marker */}
          <span
            title={`Историческое среднее ${leagueLabel}: ${signedLeagueMean}`}
            className="absolute top-0 bottom-0 w-0.5 bg-sky-500/70 dark:bg-sky-400/75 z-10"
            style={{ left: `${leagueMeanMarkerPct}%` }}
          />
          {xgGap.halfBarPct > 0 && (
            <span
              className={`absolute top-0 bottom-0 rounded-full transition-all duration-300 ${fillColorClass}`}
              style={{
                width: `${Math.max(4, xgGap.halfBarPct)}%`,
                left: xgGap.gap >= 0 ? '50%' : `${50 - Math.max(4, xgGap.halfBarPct)}%`,
              }}
            />
          )}
        </div>

        <span className={`shrink-0 ${valueColorClass}`}>
          {signedGap}
          {isCriticallyAnomalous ? ` · крит. ${signedZ}σ` : ''}
        </span>
      </div>

      {!compact && (
        <div
          className={`flex flex-wrap items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-[11px] font-mono tabular-nums ${
            isCriticallyAnomalous
              ? 'border-rose-500/40 bg-rose-500/10 text-rose-800 dark:text-rose-200'
              : anomalyLevel === 'elevated'
                ? 'border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-900/60 text-slate-700 dark:text-slate-300'
                : 'border-slate-200/70 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 text-slate-600 dark:text-slate-400'
          }`}
        >
          <span>
            Норма лиги ({leagueLabel}): <strong className="text-slate-900 dark:text-slate-100">{signedLeagueMean}</strong>{' '}
            <span className="opacity-75">(90′: {signedFullMean})</span>
          </span>
          <span>
            Откл. от лиги:{' '}
            <strong
              className={
                isCriticallyAnomalous
                  ? 'text-rose-700 dark:text-rose-300'
                  : 'text-slate-900 dark:text-slate-100'
              }
            >
              {signedDev} ({signedZ}σ)
            </strong>{' '}
            ·{' '}
            <span>
              {isCriticallyAnomalous
                ? 'Критическая аномалия'
                : anomalyLevel === 'elevated'
                  ? 'Повышенное отклонение'
                  : 'В норме'}
            </span>
          </span>
        </div>
      )}
    </div>
  );
};
