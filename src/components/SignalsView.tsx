import React, { useMemo } from 'react';
import { Bell, BellRing, Check, Radio, ArrowUpRight, TrendingUp } from 'lucide-react';
import {
  classifyPassGrade,
  computeSignalHistoricalRoi,
  filterAlertsByMinRoi,
} from '../ml/goalModel';
import { resolveSignalOutcome } from '../ml/signalStats';
import { SignalsRoiStatsPanel } from './SignalsRoiStatsPanel';
import type {
  FootballMatch,
  SavedPick,
  SignalAlert,
  UserPreferences,
} from '../types/analytics';
import type { NotificationPermissionState } from '../services/notificationService';

interface SignalsViewProps {
  alerts: SignalAlert[];
  matches: FootballMatch[];
  savedPicks: SavedPick[];
  prefs: Omit<UserPreferences, 'ownerId'>;
  permissionState: NotificationPermissionState;
  onlyOverFocus: boolean;
  onToggleOverFocus: () => void;
  onRequestPermission: () => Promise<void>;
  onTestPush: () => Promise<void>;
  onUpdatePrefs: (patch: Partial<Omit<UserPreferences, 'ownerId'>>) => void;
  onAcknowledgeAlert: (alertId: string) => void;
  onOpenMatch: (matchId: string) => void;
}

export const SignalsView: React.FC<SignalsViewProps> = ({
  alerts,
  matches,
  savedPicks,
  prefs,
  permissionState,
  onlyOverFocus,
  onToggleOverFocus,
  onRequestPermission,
  onTestPush,
  onUpdatePrefs,
  onAcknowledgeAlert,
  onOpenMatch,
}) => {
  const visibleAlerts = useMemo(
    () => filterAlertsByMinRoi(alerts, prefs.minRoiThreshold),
    [alerts, prefs.minRoiThreshold]
  );

  const hiddenByRoiCount = Math.max(0, alerts.length - visibleAlerts.length);

  return (
    <div className="space-y-6">
      {/* Control strip */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              {onlyOverFocus
                ? 'Push-сигналы выгодных рынков ТБ (Value Edge)'
                : 'Push-сигналы выгодных рынков (Value Edge)'}
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 max-w-2xl">
              Алгоритм сравнивает расчётную вероятность тоталов больше (ТБ) с коэффициентами линии и
              отправляет уведомление в фоне, когда перевес и исторический ROI превышают заданные пороги.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={onToggleOverFocus}
              className={`inline-flex items-center gap-2 rounded-lg border px-4 py-2 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                onlyOverFocus
                  ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <span>{onlyOverFocus ? 'Режим сигналов: Только ТБ' : 'Режим сигналов: ТБ + ТМ'}</span>
            </button>
            {permissionState !== 'granted' && (
              <button
                type="button"
                onClick={onRequestPermission}
                className="inline-flex items-center gap-2 rounded-lg bg-sky-600 px-4 py-2 text-sm font-medium text-white hover:bg-sky-500 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Bell className="w-4 h-4 shrink-0" />
                <span>Разрешить Push-уведомления</span>
              </button>
            )}
            <button
              type="button"
              onClick={onTestPush}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-sm font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <BellRing className="w-4 h-4 text-emerald-500 shrink-0" />
              <span>Тест сигнала</span>
            </button>
          </div>
        </div>

        <div className="mt-5 pt-5 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 md:grid-cols-4 gap-4">
          <div>
            <label
              htmlFor="value-threshold-input"
              className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5"
            >
              Минимальный Value Edge (%)
            </label>
            <input
              id="value-threshold-input"
              type="number"
              min={1}
              max={25}
              step={0.5}
              value={prefs.valueThreshold}
              onChange={(e) =>
                onUpdatePrefs({
                  valueThreshold: Math.max(0.5, Math.min(25, Number(e.target.value) || 4.5)),
                })
              }
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100"
            />
          </div>

          <div>
            <label
              htmlFor="min-confidence-input"
              className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5"
            >
              Мин. вероятность модели (%)
            </label>
            <input
              id="min-confidence-input"
              type="number"
              min={35}
              max={95}
              step={1}
              value={prefs.minConfidence}
              onChange={(e) =>
                onUpdatePrefs({
                  minConfidence: Math.max(35, Math.min(95, Number(e.target.value) || 58)),
                })
              }
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="flex flex-col justify-end">
            <button
              type="button"
              onClick={() => onUpdatePrefs({ backgroundMonitor: !prefs.backgroundMonitor })}
              className={`w-full rounded-lg border px-3 py-2 text-sm font-medium transition-colors cursor-pointer flex items-center justify-between ${
                prefs.backgroundMonitor
                  ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400'
              }`}
            >
              <span className="inline-flex items-center gap-2">
                <Radio className="w-4 h-4 shrink-0" />
                <span>Фоновый сканер</span>
              </span>
              <span className="font-mono text-xs">
                {prefs.backgroundMonitor ? 'ВКЛ' : 'ВЫКЛ'}
              </span>
            </button>
          </div>

          <div className="flex flex-col justify-end">
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 px-3 py-2 text-xs text-slate-600 dark:text-slate-300">
              Статус браузера:{' '}
              <span className="font-medium text-slate-900 dark:text-slate-100">
                {permissionState === 'granted'
                  ? 'Push разрешён'
                  : permissionState === 'denied'
                    ? 'Заблокирован в браузере'
                    : permissionState === 'unsupported'
                      ? 'Только внутри приложения'
                      : 'Ожидает разрешения'}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Aggregated Past Signal Pass-Rate Component (ROI-filtered, Value Edge > 5%) */}
      <SignalsRoiStatsPanel
        alerts={alerts}
        minRoiThreshold={prefs.minRoiThreshold}
        matches={matches}
        savedPicks={savedPicks}
        onResetRoiFilter={() => onUpdatePrefs({ minRoiThreshold: 0 })}
      />

      {/* Signals Table */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Лента выявленных сигналов ({visibleAlerts.length}
            {hiddenByRoiCount > 0 ? ` из ${alerts.length}` : ''})
          </h3>
          <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
            Фильтр: Value ≥ {prefs.valueThreshold.toFixed(1)}% · P ≥ {prefs.minConfidence}% · ROI ≥{' '}
            {prefs.minRoiThreshold >= 0 ? `+${prefs.minRoiThreshold}%` : `${prefs.minRoiThreshold}%`}
          </span>
        </div>

        {visibleAlerts.length === 0 ? (
          <div className="p-8 text-center">
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {hiddenByRoiCount > 0
                ? `Все сигналы (${hiddenByRoiCount}) скрыты фильтром исторического ROI ≥ ${prefs.minRoiThreshold}%.`
                : `Активных сигналов выше порога +${prefs.valueThreshold.toFixed(1)}% пока не зафиксировано.`}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {hiddenByRoiCount > 0
                ? 'Снизьте минимальный порог ROI на вкладке «Модель ML» или сбросьте его ниже.'
                : 'Снизьте порог Value Edge или запустите проверку лайв-матчей.'}
            </p>
            {hiddenByRoiCount > 0 && (
              <button
                type="button"
                onClick={() => onUpdatePrefs({ minRoiThreshold: 0 })}
                className="mt-3 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Сбросить фильтр ROI до 0%
              </button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {visibleAlerts.map((alert) => {
              const roiStats = computeSignalHistoricalRoi(alert);
              const potentialRoi =
                typeof alert.potentialRoi === 'number' && Number.isFinite(alert.potentialRoi)
                  ? alert.potentialRoi
                  : roiStats.potentialRoi;
              const isPositiveEdge = alert.valueEdge > 0;
              const isPositiveRoi = potentialRoi > 0;
              const passGrade = classifyPassGrade({
                probPct: alert.modelProbability,
                valueEdge: alert.valueEdge,
                potentialRoi,
                odds: alert.bookmakerOdds,
                dataReliability: 74,
              });
              const outcome = resolveSignalOutcome(alert, matches, savedPicks);
              return (
                <div
                  key={alert.id}
                  className={`px-5 py-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 transition-colors ${
                    alert.acknowledged ? 'opacity-65' : ''
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                      <span>{alert.matchLabel}</span>
                      <span className="text-slate-400">·</span>
                      <span className="text-emerald-600 dark:text-emerald-400 font-mono">
                        {alert.marketLabel}
                      </span>
                      {passGrade !== 'skip' && (
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-mono font-semibold ${
                            passGrade === 'A'
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/40'
                              : passGrade === 'B'
                                ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-sky-500/40'
                                : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/40'
                          }`}
                        >
                          Класс {passGrade}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                      Коэф. БК {alert.bookmakerOdds.toFixed(2)} · Вероятность модели{' '}
                      {alert.modelProbability.toFixed(1)}% · Стратегия {roiStats.marketTierLabel} ·{' '}
                      <span
                        className={
                          outcome === 'won'
                            ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                            : outcome === 'lost'
                              ? 'text-rose-600 dark:text-rose-400 font-medium'
                              : ''
                        }
                      >
                        {outcome === 'won'
                          ? 'Зашёл'
                          : outcome === 'lost'
                            ? 'Не зашёл'
                            : 'В игре'}
                      </span>{' '}
                      ·{' '}
                      {new Date(alert.createdAtIso).toLocaleTimeString('ru-RU', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 shrink-0">
                    {/* Value Edge & Ожидаемый ROI paired cards */}
                    <div className="grid grid-cols-2 gap-2.5">
                      <div
                        className={`rounded-lg border px-3 py-1.5 min-w-[124px] tabular-nums ${
                          isPositiveEdge
                            ? 'border-sky-500/35 bg-sky-500/10'
                            : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/60'
                        }`}
                      >
                        <div className="text-[10px] uppercase tracking-wide font-medium text-slate-500 dark:text-slate-400">
                          Value Edge
                        </div>
                        <div
                          className={`text-sm font-mono font-semibold mt-0.5 ${
                            isPositiveEdge
                              ? 'text-sky-700 dark:text-sky-300'
                              : 'text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {alert.valueEdge >= 0
                            ? `+${alert.valueEdge.toFixed(1)}%`
                            : `${alert.valueEdge.toFixed(1)}%`}
                        </div>
                        <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 whitespace-nowrap">
                          КФ {alert.bookmakerOdds.toFixed(2)} · P {alert.modelProbability.toFixed(0)}%
                        </div>
                      </div>

                      <div
                        className={`rounded-lg border px-3 py-1.5 min-w-[144px] tabular-nums ${
                          isPositiveRoi
                            ? 'border-emerald-500/35 bg-emerald-500/10'
                            : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/60'
                        }`}
                        title={`Ожидаемый ROI стратегии ${roiStats.marketTierLabel}: ист. точность ${roiStats.historicalWinRate}% (выборка n=${roiStats.sampleSize})`}
                      >
                        <div className="flex items-center gap-1 text-[10px] uppercase tracking-wide font-medium text-slate-500 dark:text-slate-400">
                          <TrendingUp
                            className={`w-3 h-3 shrink-0 ${
                              isPositiveRoi
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-slate-400'
                            }`}
                          />
                          <span>Ожидаемый ROI</span>
                        </div>
                        <div
                          className={`text-sm font-mono font-semibold mt-0.5 ${
                            isPositiveRoi
                              ? 'text-emerald-700 dark:text-emerald-300'
                              : 'text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {potentialRoi >= 0
                            ? `+${potentialRoi.toFixed(1)}%`
                            : `${potentialRoi.toFixed(1)}%`}
                        </div>
                        <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 whitespace-nowrap">
                          {roiStats.marketTierLabel} · ист. {roiStats.historicalWinRate.toFixed(0)}%
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onOpenMatch(alert.matchId)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <span>Разбор матча</span>
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </button>
                      {!alert.acknowledged && (
                        <button
                          type="button"
                          onClick={() => onAcknowledgeAlert(alert.id)}
                          aria-label={`Отметить сигнал ${alert.matchLabel} прочитанным`}
                          className="inline-flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>Прочитано</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
