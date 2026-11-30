import React from 'react';
import type { FootballMatch, MatchAnalysis } from '../types/analytics';

interface GoalDistributionChartProps {
  match: FootballMatch;
  analysis: MatchAnalysis;
}

export const GoalDistributionChart: React.FC<GoalDistributionChartProps> = ({
  match,
  analysis,
}) => {
  const maxProb = Math.max(...analysis.goalDistribution.map((b) => b.probability), 25);

  const statRows = [
    {
      label: 'xG за 90 мин',
      home: match.homeTeam.xgFor90.toFixed(2),
      away: match.awayTeam.xgFor90.toFixed(2),
    },
    {
      label: 'xGA (допущ.)',
      home: match.homeTeam.xgAgainst90.toFixed(2),
      away: match.awayTeam.xgAgainst90.toFixed(2),
    },
    {
      label: 'Удары в створ',
      home: match.homeTeam.shotsOnTarget90.toFixed(1),
      away: match.awayTeam.shotsOnTarget90.toFixed(1),
    },
    {
      label: 'Прессинг PPDA',
      home: match.homeTeam.ppda.toFixed(1),
      away: match.awayTeam.ppda.toFixed(1),
    },
    {
      label: 'Проход ТБ 2.5',
      home: `${match.homeTeam.over25Rate}%`,
      away: `${match.awayTeam.over25Rate}%`,
    },
  ];

  return (
    <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
      {/* Goal Probability Distribution */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Распределение тотала голов
          </h3>
          <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            λ = {analysis.expectedTotalGoals.toFixed(2)}
          </span>
        </div>

        <div className="grid grid-cols-6 gap-2 items-end h-32 pt-4">
          {analysis.goalDistribution.map((bucket) => {
            const heightPct = Math.max(8, (bucket.probability / maxProb) * 100);
            const isOver25 = bucket.goals >= 3;
            return (
              <div key={bucket.label} className="flex flex-col items-center h-full justify-end">
                <span className="text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-300 mb-1">
                  {bucket.probability.toFixed(0)}%
                </span>
                <div
                  className={`w-full rounded-t transition-all duration-200 ${
                    isOver25
                      ? 'bg-emerald-500/80 dark:bg-emerald-500/75'
                      : 'bg-sky-500/70 dark:bg-sky-500/65'
                  }`}
                  style={{ height: `${heightPct}%` }}
                />
                <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-1.5">
                  {bucket.label}
                </span>
              </div>
            );
          })}
        </div>

        <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
          <span>Синий: 0–2 гола (ТМ 2.5)</span>
          <span>Изумрудный: 3+ голов (ТБ 2.5)</span>
        </div>
      </div>

      {/* Team Statistical & ML Feature Breakdown */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Профиль команд и факторы ML
          </h3>
          <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {match.homeTeam.shortName} vs {match.awayTeam.shortName}
          </span>
        </div>

        <div className="space-y-2">
          {statRows.map((row) => (
            <div
              key={row.label}
              className="flex items-center justify-between text-xs py-1 border-b border-slate-100 dark:border-slate-800/70 last:border-0"
            >
              <span className="font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100 w-14">
                {row.home}
              </span>
              <span className="text-slate-500 dark:text-slate-400 text-center flex-1">
                {row.label}
              </span>
              <span className="font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100 w-14 text-right">
                {row.away}
              </span>
            </div>
          ))}
        </div>

        <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1.5">
            Вклад признаков модели в ожидаемый тотал
          </p>
          <div className="grid grid-cols-2 gap-x-4 gap-y-1">
            {analysis.featureContributions.slice(0, 4).map((f) => (
              <div key={f.label} className="flex items-center justify-between text-[11px]">
                <span className="text-slate-600 dark:text-slate-300 truncate pr-2">{f.label}</span>
                <span
                  className={`font-mono tabular-nums font-medium ${
                    f.impact >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-amber-600 dark:text-amber-400'
                  }`}
                >
                  {f.impact >= 0 ? `+${f.impact}%` : `${f.impact}%`}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
