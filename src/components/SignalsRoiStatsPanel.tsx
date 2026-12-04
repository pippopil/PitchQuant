import React, { useMemo } from 'react';
import { BarChart3 } from 'lucide-react';
import { aggregateSignalsPassStats } from '../ml/signalStats';
import type { FootballMatch, SavedPick, SignalAlert } from '../types/analytics';

interface SignalsRoiStatsPanelProps {
  alerts: SignalAlert[];
  minRoiThreshold: number;
  matches: FootballMatch[];
  savedPicks: SavedPick[];
  onResetRoiFilter?: () => void;
}

export const SignalsRoiStatsPanel: React.FC<SignalsRoiStatsPanelProps> = ({
  alerts,
  minRoiThreshold,
  matches,
  savedPicks,
  onResetRoiFilter,
}) => {
  const stats = useMemo(
    () =>
      aggregateSignalsPassStats({
        alerts,
        minRoiThreshold,
        matches,
        savedPicks,
        valueEdgeThreshold: 5,
      }),
    [alerts, minRoiThreshold, matches, savedPicks]
  );

  const hasSettled = stats.settledCount > 0;
  const passRate = stats.effectivePassRatePct;
  const roiFilterLabel =
    minRoiThreshold >= 0 ? `+${minRoiThreshold}%` : `${minRoiThreshold}%`;

  return (
    <section
      aria-label="Агрегированная статистика прошлых сигналов"
      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden"
    >
      <div className="px-5 py-4 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-emerald-500 shrink-0" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Статистика прошлых сигналов · Value Edge &gt; 5%
            </h3>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-2xl">
            Агрегация сигналов, прошедших порог исторического ROI ({roiFilterLabel}). Показывает
            средний процент прохода по завершённым исходам и исторической калибровке модели.
          </p>
        </div>

        <div className="text-right text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
          <span>Фильтр ROI ≥ {roiFilterLabel}</span>
          <span className="mx-1.5" aria-hidden="true">
            ·
          </span>
          <span>Value Edge &gt; 5.0%</span>
        </div>
      </div>

      {/* 4-column summary strip */}
      <div className="border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800">
        <div className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Средний % прохода (Value &gt; 5%)
          </p>
          <p
            className={`mt-1 text-2xl font-semibold font-mono tabular-nums ${
              passRate === null
                ? 'text-slate-400 dark:text-slate-500'
                : passRate >= 55
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-amber-600 dark:text-amber-400'
            }`}
          >
            {passRate !== null ? `${passRate.toFixed(1)}%` : '—'}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {stats.edgeOver5Count === 0
              ? 'Нет сигналов с Value Edge > 5%'
              : hasSettled
                ? `Факт: ${stats.wonCount} из ${stats.settledCount} заверш. · ист. ${stats.expectedPassRatePct?.toFixed(1)}%`
                : `Ист. оценка модели · в игре: ${stats.pendingCount}`}
          </p>
        </div>

        <div className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Сигналов в выборке (ROI + Value &gt; 5%)
          </p>
          <p className="mt-1 text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {stats.edgeOver5Count}
            <span className="text-sm font-normal text-slate-500 dark:text-slate-400">
              {' '}
              из {stats.roiFilteredCount}
            </span>
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            Отсеяно фильтром ROI: {stats.filteredOutByRoiCount} · всего: {stats.totalRecordedSignals}
          </p>
        </div>

        <div className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Средний Value Edge (&gt; 5%)
          </p>
          <p className="mt-1 text-2xl font-semibold font-mono tabular-nums text-sky-600 dark:text-sky-400">
            {stats.avgValueEdgePct !== null ? `+${stats.avgValueEdgePct.toFixed(1)}%` : '—'}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {stats.comparisonLe5Count > 0 && stats.comparisonLe5ExpectedPassPct !== null
              ? `При Value ≤ 5%: проход ${stats.comparisonLe5ExpectedPassPct.toFixed(1)}% (${stats.comparisonLe5Count})`
              : 'Минимальный перевес выборки: > 5.0%'}
          </p>
        </div>

        <div className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Средний ожидаемый ROI
          </p>
          <p
            className={`mt-1 text-2xl font-semibold font-mono tabular-nums ${
              stats.avgPotentialRoiPct === null
                ? 'text-slate-400 dark:text-slate-500'
                : stats.avgPotentialRoiPct >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
            }`}
          >
            {stats.avgPotentialRoiPct !== null
              ? `${stats.avgPotentialRoiPct >= 0 ? '+' : ''}${stats.avgPotentialRoiPct.toFixed(1)}%`
              : '—'}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            Расчётный ROI стратегии по отфильтрованным рынкам
          </p>
        </div>
      </div>

      {/* Market tier breakdown or empty action */}
      {stats.tierBreakdown.length > 0 ? (
        <div className="border-t border-slate-200 dark:border-slate-800 px-5 py-3.5 bg-slate-50/70 dark:bg-slate-900/40">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Разбивка прохода по категориям рынков (Value Edge &gt; 5%)
            </span>
            <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {hasSettled
                ? `Завершено: ${stats.settledCount} (${stats.wonCount} зашло / ${stats.lostCount} мимо)`
                : 'Ожидают расчёта по итогам матчей'}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {stats.tierBreakdown.map((tier) => {
              const displayPass =
                tier.actualPassRatePct !== null
                  ? tier.actualPassRatePct
                  : tier.expectedPassRatePct;
              const passLabel =
                tier.actualPassRatePct !== null
                  ? `${tier.actualPassRatePct.toFixed(1)}% факт (${tier.wonCount}/${tier.settledCount})`
                  : `${tier.expectedPassRatePct.toFixed(1)}% ист.`;

              return (
                <div key={tier.tierLabel} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs tabular-nums">
                    <span className="font-mono font-medium text-slate-800 dark:text-slate-200">
                      {tier.tierLabel} ({tier.count})
                    </span>
                    <span className="font-mono text-slate-600 dark:text-slate-300">
                      {passLabel} · ROI {tier.avgRoiPct >= 0 ? `+${tier.avgRoiPct.toFixed(1)}%` : `${tier.avgRoiPct.toFixed(1)}%`}
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-emerald-500"
                      style={{ width: `${Math.max(4, Math.min(100, displayPass))}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        stats.filteredOutByRoiCount > 0 &&
        onResetRoiFilter && (
          <div className="border-t border-slate-200 dark:border-slate-800 px-5 py-3 flex flex-wrap items-center justify-between gap-3 bg-slate-50/70 dark:bg-slate-900/40">
            <span className="text-xs text-slate-600 dark:text-slate-300">
              Все {stats.filteredOutByRoiCount} записанных сигналов отсеяны порогом ROI ≥{' '}
              {roiFilterLabel}.
            </span>
            <button
              type="button"
              onClick={onResetRoiFilter}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
            >
              Сбросить порог ROI до 0%
            </button>
          </div>
        )
      )}
    </section>
  );
};
