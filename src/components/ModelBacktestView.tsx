import React from 'react';
import { MODEL_BACKTEST_METRICS } from '../data/matchesData';

export const ModelBacktestView: React.FC = () => {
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
