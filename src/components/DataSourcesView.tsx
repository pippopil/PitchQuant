import React from 'react';
import { RefreshCw, CheckCircle2, ShieldAlert, AlertTriangle, Database } from 'lucide-react';
import type { SourceConnectorStatus } from '../types/analytics';

interface DataSourcesViewProps {
  sources: SourceConnectorStatus[];
  fetchedAtIso: string | null;
  isRefreshing: boolean;
  totalParsedMatches: number;
  onRefresh: () => Promise<void>;
}

export const DataSourcesView: React.FC<DataSourcesViewProps> = ({
  sources,
  fetchedAtIso,
  isRefreshing,
  totalParsedMatches,
  onRefresh,
}) => {
  const onlineCount = sources.filter((s) => s.status === 'online').length;

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <Database className="w-5 h-5 text-sky-500 mt-0.5 shrink-0" />
            <div>
              <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                Парсеры линий и статистики матчей
              </h2>
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400 max-w-3xl leading-relaxed">
                Серверная часть опрашивает реальные ленты букмекеров и трекер Flashscore:
                коэффициенты ТБ/ТМ и live-таймеры загружаются из Фонбет, статистика ударов,
                владения и xG — из Flashscore. Для BetBoom и 1xСтавка проверяется прямой доступ
                с диагностикой региональных WAF-ограничений.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={isRefreshing}
            onClick={onRefresh}
            className="inline-flex items-center gap-2 rounded-lg bg-sky-600 px-4 py-2 text-sm font-medium text-white hover:bg-sky-500 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-4 h-4 shrink-0 ${isRefreshing ? 'animate-spin' : ''}`} />
            <span>{isRefreshing ? 'Опрос серверов...' : 'Обновить парсеры'}</span>
          </button>
        </div>

        <div className="mt-5 pt-4 border-t border-slate-200 dark:border-slate-800 grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
          <div>
            <p className="text-slate-500 dark:text-slate-400">Активных парсеров</p>
            <p className="mt-0.5 text-lg font-semibold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
              {onlineCount} / {sources.length}
            </p>
          </div>
          <div>
            <p className="text-slate-500 dark:text-slate-400">Матчей в аналитике</p>
            <p className="mt-0.5 text-lg font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {totalParsedMatches}
            </p>
          </div>
          <div>
            <p className="text-slate-500 dark:text-slate-400">Последний опрос</p>
            <p className="mt-0.5 text-lg font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {fetchedAtIso
                ? new Date(fetchedAtIso).toLocaleTimeString('ru-RU', {
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                  })
                : '—'}
            </p>
          </div>
          <div>
            <p className="text-slate-500 dark:text-slate-400">Кэш сервера</p>
            <p className="mt-0.5 text-lg font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              20 сек
            </p>
          </div>
        </div>
      </div>

      {/* 4 Source Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {sources.map((src) => {
          const isOnline = src.status === 'online';
          const isWaf = src.status === 'blocked_waf';

          return (
            <div
              key={src.id}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 flex flex-col justify-between gap-4"
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                      {src.name}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {src.role}
                    </p>
                  </div>

                  <span
                    className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${
                      isOnline
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : isWaf
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {isOnline ? (
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                    ) : isWaf ? (
                      <ShieldAlert className="w-4 h-4 shrink-0" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                    )}
                    <span>
                      {isOnline
                        ? 'Онлайн'
                        : isWaf
                          ? 'Ограничен WAF'
                          : 'Ошибка сети'}
                    </span>
                  </span>
                </div>

                <p className="mt-3 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {src.note}
                </p>
              </div>

              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-3 gap-2 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                <div>
                  <span className="block text-[11px] font-sans">HTTP</span>
                  <span className="text-slate-900 dark:text-slate-200">
                    {src.httpStatus ?? '—'}
                  </span>
                </div>
                <div>
                  <span className="block text-[11px] font-sans">Задержка</span>
                  <span className="text-slate-900 dark:text-slate-200">
                    {src.latencyMs} мс
                  </span>
                </div>
                <div>
                  <span className="block text-[11px] font-sans">Событий</span>
                  <span className="text-slate-900 dark:text-slate-200">
                    {src.eventsCount}
                  </span>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
