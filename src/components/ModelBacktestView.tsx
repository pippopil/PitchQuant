import React from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { MODEL_BACKTEST_METRICS } from '../data/matchesData';

interface ModelBacktestViewProps {
  minRoiThreshold: number;
  onChangeMinRoi: (nextRoi: number) => void;
}

const ROI_PRESETS = [0, 5, 10, 15, 20];

export const ModelBacktestView: React.FC<ModelBacktestViewProps> = ({
  minRoiThreshold,
  onChangeMinRoi,
}) => {
  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5">
        <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
          Архитектура ML-прогнозирования и калибровка вероятностей
        </h2>
        <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400 max-w-3xl leading-relaxed">
          Расчёт вероятностей тотала голов строится на ансамбле из модели Диксона–Коулза,
          лог-линейной регрессии по ожидаемым голам (xG, Big Chances, PPDA) и байесовского
          обновления в реальном времени с учётом счёта, красных карточек и темпа ударов.
        </p>

        <div className="mt-5 grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3.5">
            <p className="text-xs text-slate-500 dark:text-slate-400">Выборка валидации</p>
            <p className="mt-1 text-xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {MODEL_BACKTEST_METRICS.sampleMatches.toLocaleString('ru-RU')} матчей
            </p>
          </div>
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3.5">
            <p className="text-xs text-slate-500 dark:text-slate-400">Оценка Брайера (Brier)</p>
            <p className="mt-1 text-xl font-semibold font-mono tabular-nums text-sky-600 dark:text-sky-400">
              {MODEL_BACKTEST_METRICS.brierScore}
            </p>
          </div>
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3.5">
            <p className="text-xs text-slate-500 dark:text-slate-400">ROI при Value ≥ 4.5%</p>
            <p className="mt-1 text-xl font-semibold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
              +{MODEL_BACKTEST_METRICS.valuePicksRoi}%
            </p>
          </div>
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3.5">
            <p className="text-xs text-slate-500 dark:text-slate-400">Точность ТБ / ТМ 2.5</p>
            <p className="mt-1 text-xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {MODEL_BACKTEST_METRICS.hitRateOver25}% / {MODEL_BACKTEST_METRICS.hitRateUnder25}%
            </p>
          </div>
        </div>
      </div>

      {/* Strategy Filter: Minimum Historical ROI Slider */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4 text-emerald-500 shrink-0" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Фильтр сигналов по минимальному историческому ROI
              </h3>
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 max-w-2xl">
              Отсеивает сигналы на вкладке «Сигналы Value» и в фоновом сканере, если ожидаемая
              историческая доходность стратегии для данного рынка ниже заданного порога.
            </p>
          </div>

          <div className="text-right shrink-0">
            <span className="text-xs text-slate-500 dark:text-slate-400 block">
              Активный порог
            </span>
            <span className="text-xl font-semibold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
              {minRoiThreshold >= 0 ? `+${minRoiThreshold}%` : `${minRoiThreshold}%`}
            </span>
          </div>
        </div>

        <div className="mt-4 space-y-3">
          <div className="flex items-center gap-4">
            <label htmlFor="min-roi-slider" className="sr-only">
              Минимальный исторический ROI (%)
            </label>
            <input
              id="min-roi-slider"
              type="range"
              min={-5}
              max={40}
              step={1}
              value={minRoiThreshold}
              onChange={(e) => onChangeMinRoi(Number(e.target.value))}
              className="w-full accent-emerald-500 cursor-pointer"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
            <div className="flex items-center gap-3 font-mono tabular-nums">
              <span>-5%</span>
              <span>0%</span>
              <span>+15%</span>
              <span>+40%</span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {ROI_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => onChangeMinRoi(preset)}
                  className={`rounded-md border px-2.5 py-1 text-xs font-mono tabular-nums transition-colors cursor-pointer whitespace-nowrap ${
                    minRoiThreshold === preset
                      ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-semibold'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {preset >= 0 ? `+${preset}%` : `${preset}%`}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Calibration chart */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
            Кривая калибровки (Прогноз модели vs Факт исходов)
          </h3>
          <div className="space-y-3">
            {MODEL_BACKTEST_METRICS.calibrationBuckets.map((row) => (
              <div key={row.bucket} className="space-y-1">
                <div className="flex items-center justify-between text-xs tabular-nums">
                  <span className="font-mono text-slate-600 dark:text-slate-300">
                    Диапазон {row.bucket} ({row.count} игр)
                  </span>
                  <span className="font-mono text-slate-900 dark:text-slate-100">
                    Прогноз {row.predicted}% · Факт {row.actual}%
                  </span>
                </div>
                <div className="h-2 rounded bg-slate-100 dark:bg-slate-800 overflow-hidden relative">
                  <div
                    className="h-full bg-sky-500/40 absolute left-0 top-0"
                    style={{ width: `${row.predicted}%` }}
                  />
                  <div
                    className="h-full bg-emerald-500 absolute left-0 top-0 opacity-85"
                    style={{ width: `${row.actual}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Formula pipeline explanation */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-4">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Этапы расчёта в реальном времени
          </h3>
          <div className="space-y-3 text-sm text-slate-600 dark:text-slate-300">
            <div className="pb-3 border-b border-slate-100 dark:border-slate-800">
              <p className="font-medium text-slate-900 dark:text-slate-100">
                1. Прематч-приор (λ_home, λ_away)
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Объединяет xG атаки и допущенного xGA соперника, качество моментов (Big Chances),
                интенсивность прессинга PPDA и фактор домашнего поля.
              </p>
            </div>
            <div className="pb-3 border-b border-slate-100 dark:border-slate-800">
              <p className="font-medium text-slate-900 dark:text-slate-100">
                2. Экспоненциальное Live-смешивание α(t)
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                По мере хода матча вес α(t) = 1 − exp(−t / 34) плавно переносит оценку с
                предматчевой статистики на текущий темп xG, удары в створ и опасные атаки.
              </p>
            </div>
            <div>
              <p className="font-medium text-slate-900 dark:text-slate-100">
                3. Детектор Value Edge и критерий Келли
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Выявляет недооценённые линии ТБ/ТМ по формуле EV = (КФ_БК × P_модели) − 1 и
                рассчитывает безопасную долю банка (0.25 Kelly).
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
