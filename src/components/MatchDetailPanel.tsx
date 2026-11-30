import React from 'react';
import { Bookmark, Check, FastForward, Plus, RefreshCw } from 'lucide-react';
import type { FootballMatch, MarketSide, MatchAnalysis, SavedPick } from '../types/analytics';
import { TrendVisualizer } from './TrendVisualizer';
import { GoalDistributionChart } from './GoalDistributionChart';

interface MatchDetailPanelProps {
  match: FootballMatch;
  analysis: MatchAnalysis;
  savedPicks: SavedPick[];
  onlyOverFocus?: boolean;
  onSavePick: (match: FootballMatch, analysis: MatchAnalysis, side: MarketSide, line: number) => void;
  onSimulateTick: (matchId: string) => void;
  onSimulateGoal: (matchId: string, team: 'home' | 'away') => void;
  onRefreshStats?: (matchId: string, flashscoreId: string) => Promise<void>;
  isRefreshingStats?: boolean;
}

export const MatchDetailPanel: React.FC<MatchDetailPanelProps> = ({
  match,
  analysis,
  savedPicks,
  onlyOverFocus = true,
  onSavePick,
  onSimulateTick,
  onSimulateGoal,
  onRefreshStats,
  isRefreshingStats = false,
}) => {
  const isLive = match.status === 'live';
  const top = analysis.topRecommendation;

  const isSaved = (side: MarketSide, line: number) =>
    savedPicks.some(
      (p) =>
        p.matchId === match.id &&
        p.marketType === side &&
        p.line === line &&
        p.status === 'active'
    );

  return (
    <div className="space-y-4">
      {/* Match Header & Key Quantitative Summary */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {match.league} · {match.dataOrigin ? `Данные: ${match.dataOrigin}` : match.weatherNote} ·{' '}
              {isLive ? `Live ${match.live.minute}′` : `Начало ${match.kickoffTime}`}
            </p>
            <h2 className="mt-1 text-xl font-bold text-slate-900 dark:text-slate-100 flex items-center gap-3">
              <span>{match.homeTeam.name}</span>
              <span className="font-mono tabular-nums text-sky-600 dark:text-sky-400">
                {match.status === 'prematch'
                  ? '— : —'
                  : `${match.live.homeGoals} : ${match.live.awayGoals}`}
              </span>
              <span>{match.awayTeam.name}</span>
            </h2>
          </div>

          {/* Live Telemetry & Flashscore Controls */}
          {(isLive || (match.flashscoreId && onRefreshStats)) && (
            <div className="flex flex-wrap items-center gap-2">
              {match.flashscoreId && onRefreshStats && (
                <button
                  type="button"
                  disabled={isRefreshingStats}
                  onClick={() => void onRefreshStats(match.id, match.flashscoreId!)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/10 px-3 py-1.5 text-xs font-medium text-sky-700 dark:text-sky-300 hover:bg-sky-500/20 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isRefreshingStats ? 'animate-spin' : ''}`} />
                  <span>{isRefreshingStats ? 'Обновление xG...' : 'Статистика Flashscore'}</span>
                </button>
              )}
              {isLive && (
                <>
                  <button
                    type="button"
                    onClick={() => onSimulateTick(match.id)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <FastForward className="w-3.5 h-3.5" />
                    <span>+2 мин</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onSimulateGoal(match.id, 'home')}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Гол {match.homeTeam.shortName}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onSimulateGoal(match.id, 'away')}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Гол {match.awayTeam.shortName}</span>
                  </button>
                </>
              )}
            </div>
          )}
        </div>

        {/* 4-column quantitative telemetry strip */}
        <div className="mt-4 pt-4 border-t border-slate-200 dark:border-slate-800 grid grid-cols-2 sm:grid-cols-4 gap-4">
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">Ожидаемый тотал (λ)</p>
            <p className="mt-0.5 text-lg font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {analysis.expectedTotalGoals.toFixed(2)} гола
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {isLive ? 'Текущий xG (Хоз / Гос)' : 'Прематч xG (Хоз / Гос)'}
            </p>
            <p className="mt-0.5 text-lg font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {isLive
                ? `${match.live.homeXG.toFixed(2)} / ${match.live.awayXG.toFixed(2)}`
                : `${analysis.prematchLambdaHome.toFixed(2)} / ${analysis.prematchLambdaAway.toFixed(2)}`}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {isLive ? 'Live-импульс темпа' : 'Вес Live-данных α(t)'}
            </p>
            <p className="mt-0.5 text-lg font-semibold font-mono tabular-nums text-sky-600 dark:text-sky-400">
              {isLive ? `${analysis.momentumIndex} / 100` : 'Прематч приор'}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {top?.marketType === 'over' ? 'Лучший сигнал ТБ' : 'Лучший сигнал ML'}
            </p>
            <p className="mt-0.5 text-lg font-semibold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
              {top
                ? `${top.label} (${top.valueEdge >= 0 ? `+${top.valueEdge}%` : `${top.valueEdge}%`})`
                : 'Завершён'}
            </p>
            {top && (
              <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5 whitespace-nowrap">
                ROI: {top.potentialRoi >= 0 ? `+${top.potentialRoi}%` : `${top.potentialRoi}%`} · Ист. {Math.round(top.historicalWinRate)}%
              </p>
            )}
          </div>
        </div>

        {/* Live Telemetry Bar if Live */}
        {isLive && (
          <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800/70 flex flex-wrap items-center gap-x-6 gap-y-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            <span>
              Удары в створ: <strong className="text-slate-800 dark:text-slate-200">{match.live.homeShotsOnTarget} : {match.live.awayShotsOnTarget}</strong>
            </span>
            <span>
              Опасные атаки: <strong className="text-slate-800 dark:text-slate-200">{match.live.homeDangerousAttacks} : {match.live.awayDangerousAttacks}</strong>
            </span>
            <span>
              Угловые: <strong className="text-slate-800 dark:text-slate-200">{match.live.homeCorners} : {match.live.awayCorners}</strong>
            </span>
            <span>
              Владение: <strong className="text-slate-800 dark:text-slate-200">{match.live.possessionHome}% : {100 - match.live.possessionHome}%</strong>
            </span>
          </div>
        )}

        {/* Comparative Bookmaker Quotes */}
        {match.bookmakerQuotes && match.bookmakerQuotes.length > 0 && (
          <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800/70 flex flex-wrap items-center gap-x-6 gap-y-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            <span>Котировки БК:</span>
            {match.bookmakerQuotes.map((q) => (
              <span key={`${q.sourceId}-${q.line}`} className="font-mono">
                <strong className="font-sans text-slate-800 dark:text-slate-200">{q.sourceName}</strong>{' '}
                (Т {q.line.toFixed(1)}): ТБ {q.overOdds.toFixed(2)} / ТМ {q.underOdds.toFixed(2)}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Over/Under Lines Matrix */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Матрица тоталов (акцент на ТБ) и поиск Value
          </h3>
          {top && (
            <span className="text-xs font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
              Келли (0.25): {top.kellyFraction}% от банка · Уверенность {top.confidence}%
            </span>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                <th className="py-2.5 px-3.5 font-medium">Линия</th>
                <th className="py-2.5 px-2.5 font-semibold text-right text-emerald-700 dark:text-emerald-400">P(ТБ)</th>
                <th className="py-2.5 px-2.5 font-semibold text-right text-emerald-700 dark:text-emerald-400">КФ ТБ</th>
                <th className="py-2.5 px-2.5 font-semibold text-right text-emerald-700 dark:text-emerald-400">Value ТБ</th>
                <th className="py-2.5 px-2.5 font-semibold text-right text-emerald-700 dark:text-emerald-400">ROI ТБ</th>
                <th className="py-2.5 px-2.5 font-medium text-right">P(ТМ)</th>
                <th className="py-2.5 px-2.5 font-medium text-right">КФ ТМ</th>
                <th className="py-2.5 px-2.5 font-medium text-right">Value ТМ</th>
                <th className="py-2.5 px-2.5 font-medium text-right">ROI ТМ</th>
                <th className="py-2.5 px-3.5 font-medium text-right">Сохранить</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
              {analysis.markets.map((m) => {
                const isSettled = m.settledState === 'over_won';
                const overSavePreferred = onlyOverFocus
                  ? m.overValueEdge >= m.underValueEdge || (m.overProb >= 28 && m.overValueEdge >= -8)
                  : m.overValueEdge >= m.underValueEdge;
                const recSide: MarketSide = overSavePreferred ? 'over' : 'under';
                const alreadySaved = isSaved(recSide, m.line);
                const hasOverValue = m.overValueEdge >= 3.5;
                const hasUnderValue = m.underValueEdge >= 3.5;

                return (
                  <tr
                    key={m.line}
                    className={`transition-colors ${
                      isSettled
                        ? 'opacity-50'
                        : hasOverValue
                          ? 'bg-emerald-500/[0.04] hover:bg-emerald-500/[0.08]'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <td className="py-2.5 px-3.5 font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                      {m.line.toFixed(1)}
                    </td>
                    <td className="py-2.5 px-2.5 text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                      {m.overProb.toFixed(1)}%
                    </td>
                    <td className="py-2.5 px-2.5 text-right font-mono font-medium tabular-nums text-slate-800 dark:text-slate-200">
                      {m.overBookieOdds.toFixed(2)}
                    </td>
                    <td
                      className={`py-2.5 px-2.5 text-right font-mono tabular-nums font-semibold ${
                        hasOverValue
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : m.overValueEdge > 0
                            ? 'text-sky-600 dark:text-sky-400'
                            : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {isSettled
                        ? 'Пробит'
                        : m.overValueEdge >= 0
                          ? `+${m.overValueEdge.toFixed(1)}%`
                          : `${m.overValueEdge.toFixed(1)}%`}
                    </td>
                    <td
                      className={`py-2.5 px-2.5 text-right font-mono tabular-nums font-semibold ${
                        m.overPotentialRoi >= 4
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : m.overPotentialRoi > 0
                            ? 'text-sky-600 dark:text-sky-400'
                            : 'text-slate-500 dark:text-slate-400'
                      }`}
                      title={`Историческая точность калибровки: ${m.overHistoricalWinRate.toFixed(1)}% (n=${m.historicalSampleSize})`}
                    >
                      {isSettled
                        ? '—'
                        : m.overPotentialRoi >= 0
                          ? `+${m.overPotentialRoi.toFixed(1)}%`
                          : `${m.overPotentialRoi.toFixed(1)}%`}
                    </td>
                    <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-400 dark:text-slate-500">
                      {m.underProb.toFixed(1)}%
                    </td>
                    <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-400 dark:text-slate-500">
                      {m.underBookieOdds.toFixed(2)}
                    </td>
                    <td
                      className={`py-2.5 px-2.5 text-right font-mono tabular-nums ${
                        !onlyOverFocus && hasUnderValue
                          ? 'font-medium text-emerald-600 dark:text-emerald-400'
                          : !onlyOverFocus && m.underValueEdge > 0
                            ? 'text-sky-600 dark:text-sky-400'
                            : 'text-slate-400 dark:text-slate-500'
                      }`}
                    >
                      {isSettled
                        ? '—'
                        : m.underValueEdge >= 0
                          ? `+${m.underValueEdge.toFixed(1)}%`
                          : `${m.underValueEdge.toFixed(1)}%`}
                    </td>
                    <td
                      className={`py-2.5 px-2.5 text-right font-mono tabular-nums ${
                        !onlyOverFocus && m.underPotentialRoi >= 4
                          ? 'font-medium text-emerald-600 dark:text-emerald-400'
                          : !onlyOverFocus && m.underPotentialRoi > 0
                            ? 'text-sky-600 dark:text-sky-400'
                            : 'text-slate-400 dark:text-slate-500'
                      }`}
                      title={`Историческая точность калибровки: ${m.underHistoricalWinRate.toFixed(1)}% (n=${m.historicalSampleSize})`}
                    >
                      {isSettled
                        ? '—'
                        : m.underPotentialRoi >= 0
                          ? `+${m.underPotentialRoi.toFixed(1)}%`
                          : `${m.underPotentialRoi.toFixed(1)}%`}
                    </td>
                    <td className="py-2.5 px-3.5 text-right">
                      {isSettled ? (
                        <span className="text-xs text-emerald-600 dark:text-emerald-400 font-medium">
                          Зашёл
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={alreadySaved}
                          onClick={() => onSavePick(match, analysis, recSide, m.line)}
                          className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                            alreadySaved
                              ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 cursor-default'
                              : recSide === 'over' && hasOverValue
                                ? 'border border-emerald-500/50 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 cursor-pointer'
                                : 'border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer'
                          }`}
                        >
                          {alreadySaved ? (
                            <>
                              <Check className="w-3.5 h-3.5" />
                              <span>Сохранено</span>
                            </>
                          ) : (
                            <>
                              <Bookmark className="w-3.5 h-3.5" />
                              <span>
                                В избранное ({recSide === 'over' ? 'ТБ' : 'ТМ'} {m.line})
                              </span>
                            </>
                          )}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="px-4 py-2.5 border-t border-slate-100 dark:border-slate-800/70 text-[11px] text-slate-500 dark:text-slate-400">
          Потенциальный ROI рассчитан на основе исторической калибровки модели (4 820 матчей),
          фактической точности по корзине вероятностей и поправки на рынок ТБ/ТМ.
        </div>
      </div>

      {/* Trend Visualization */}
      <TrendVisualizer
        trendHistory={match.trendHistory}
        homeName={match.homeTeam.name}
        awayName={match.awayTeam.name}
        isLive={isLive}
      />

      {/* Exact Goal Distribution + Team Stats */}
      <GoalDistributionChart match={match} analysis={analysis} />
    </div>
  );
};
