import React from 'react';
import { Cloud, Trash2, ArrowUpRight } from 'lucide-react';
import type { SavedPick } from '../types/analytics';
import { computeMarketHistoricalRoi } from '../ml/goalModel';

interface SavedPicksViewProps {
  picks: SavedPick[];
  isSignedIn: boolean;
  userEmail: string | null;
  onSignIn: () => Promise<void>;
  onUpdateStatus: (pickId: string, status: 'won' | 'lost' | 'void') => void;
  onDeletePick: (pickId: string) => void;
  onOpenMatch: (matchId: string) => void;
}

export const SavedPicksView: React.FC<SavedPicksViewProps> = ({
  picks,
  isSignedIn,
  userEmail,
  onSignIn,
  onUpdateStatus,
  onDeletePick,
  onOpenMatch,
}) => {
  const activeCount = picks.filter((p) => p.status === 'active').length;
  const wonCount = picks.filter((p) => p.status === 'won').length;
  const settledCount = picks.filter((p) => p.status === 'won' || p.status === 'lost').length;
  const winRate = settledCount > 0 ? Math.round((wonCount / settledCount) * 100) : 0;
  const avgEdge =
    picks.length > 0
      ? picks.reduce((sum, p) => sum + p.valueEdge, 0) / picks.length
      : 0;
  const pickRois = picks.map((p) =>
    computeMarketHistoricalRoi({
      side: p.marketType,
      line: p.line,
      modelProbPct: p.modelProbability,
      bookmakerOdds: p.bookmakerOdds,
      isLive: p.isLiveSnapshot,
    })
  );
  const avgPotentialRoi =
    pickRois.length > 0
      ? pickRois.reduce((sum, r) => sum + r.potentialRoi, 0) / pickRois.length
      : 0;

  return (
    <div className="space-y-6">
      {/* Cross-device sync banner */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <Cloud
            className={`w-5 h-5 mt-0.5 shrink-0 ${
              isSignedIn ? 'text-emerald-500' : 'text-slate-400'
            }`}
          />
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {isSignedIn
                ? `Облачная синхронизация активна · ${userEmail ?? 'Google'}`
                : 'Локальное хранение (включите синхронизацию между устройствами)'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {isSignedIn
                ? 'Все сохранённые прогнозы, настройки порогов Value и сигналы автоматически синхронизируются в реальном времени.'
                : 'Войдите через Google, чтобы ваши сохранённые прогнозы ТБ/ТМ и настройки сигналов были доступны на телефоне и компьютере.'}
            </p>
          </div>
        </div>

        {!isSignedIn && (
          <button
            type="button"
            onClick={onSignIn}
            className="rounded-lg bg-sky-600 px-4 py-2 text-sm font-medium text-white hover:bg-sky-500 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            Синхронизировать с Google
          </button>
        )}
      </div>

      {/* KPI summary row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Всего прогнозов</p>
          <p className="mt-1 text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {picks.length}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">В игре (активные)</p>
          <p className="mt-1 text-2xl font-semibold font-mono tabular-nums text-sky-600 dark:text-sky-400">
            {activeCount}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Точность расчёта</p>
          <p className="mt-1 text-2xl font-semibold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
            {settledCount > 0 ? `${winRate}%` : '—'}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Средний Value / ROI</p>
          <p className="mt-1 text-xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {picks.length > 0
              ? `${avgEdge >= 0 ? '+' : ''}${avgEdge.toFixed(1)}% / ${avgPotentialRoi >= 0 ? '+' : ''}${avgPotentialRoi.toFixed(1)}%`
              : '—'}
          </p>
        </div>
      </div>

      {/* Saved Picks Table */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Журнал избранных прогнозов ТБ / ТМ
          </h3>
        </div>

        {picks.length === 0 ? (
          <div className="p-8 text-center">
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Список сохранённых прогнозов пуст.
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Выберите матч на главном экране и нажмите «В избранное» напротив линии ТБ или ТМ.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4 font-medium">Матч</th>
                  <th className="py-3 px-4 font-medium">Рынок</th>
                  <th className="py-3 px-4 font-medium text-right">Вероятность</th>
                  <th className="py-3 px-4 font-medium text-right">КФ БК</th>
                  <th className="py-3 px-4 font-medium text-right">Value</th>
                  <th className="py-3 px-4 font-medium text-right">Потенц. ROI</th>
                  <th className="py-3 px-4 font-medium">Статус</th>
                  <th className="py-3 px-4 font-medium text-right">Управление</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                {picks.map((pick, idx) => {
                  const roiInfo = pickRois[idx];
                  return (
                  <tr
                    key={pick.id}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        onClick={() => onOpenMatch(pick.matchId)}
                        className="font-medium text-slate-900 dark:text-slate-100 hover:text-sky-500 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <span>{pick.matchLabel}</span>
                        <ArrowUpRight className="w-3.5 h-3.5 text-slate-400" />
                      </button>
                      <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                        {pick.league} · {pick.isLiveSnapshot ? `Live ${pick.minuteAtPick}′ (${pick.scoreAtPick})` : 'Прематч'}
                      </div>
                    </td>
                    <td className="py-3 px-4 font-mono font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {pick.marketType === 'over' ? 'ТБ' : 'ТМ'} {pick.line}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {pick.modelProbability.toFixed(1)}%
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {pick.bookmakerOdds.toFixed(2)}
                    </td>
                    <td
                      className={`py-3 px-4 text-right font-mono tabular-nums font-medium ${
                        pick.valueEdge > 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {pick.valueEdge >= 0 ? `+${pick.valueEdge.toFixed(1)}%` : `${pick.valueEdge.toFixed(1)}%`}
                    </td>
                    <td
                      className={`py-3 px-4 text-right font-mono tabular-nums font-medium ${
                        roiInfo.potentialRoi > 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                      title={`Историческая точность: ${roiInfo.historicalWinRate}% (n=${roiInfo.sampleSize})`}
                    >
                      {roiInfo.potentialRoi >= 0
                        ? `+${roiInfo.potentialRoi.toFixed(1)}%`
                        : `${roiInfo.potentialRoi.toFixed(1)}%`}
                    </td>
                    <td className="py-3 px-4 text-xs font-medium whitespace-nowrap">
                      {pick.status === 'active' && (
                        <span className="text-sky-600 dark:text-sky-400">Активен</span>
                      )}
                      {pick.status === 'won' && (
                        <span className="text-emerald-600 dark:text-emerald-400">Зашёл</span>
                      )}
                      {pick.status === 'lost' && (
                        <span className="text-rose-600 dark:text-rose-400">Не зашёл</span>
                      )}
                      {pick.status === 'void' && (
                        <span className="text-slate-500 dark:text-slate-400">Возврат</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {pick.status === 'active' && (
                          <>
                            <button
                              type="button"
                              onClick={() => onUpdateStatus(pick.id, 'won')}
                              className="rounded px-2 py-1 text-xs font-medium bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/25 cursor-pointer"
                            >
                              Зашёл
                            </button>
                            <button
                              type="button"
                              onClick={() => onUpdateStatus(pick.id, 'lost')}
                              className="rounded px-2 py-1 text-xs font-medium bg-rose-500/15 text-rose-700 dark:text-rose-300 hover:bg-rose-500/25 cursor-pointer"
                            >
                              Мимо
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => onDeletePick(pick.id)}
                          aria-label={`Удалить прогноз ${pick.matchLabel}`}
                          className="p-1.5 rounded text-slate-400 hover:text-rose-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
