import React, { useState } from 'react';
import {
  RefreshCw,
  CheckCircle2,
  ShieldAlert,
  AlertTriangle,
  Database,
  ExternalLink,
  Upload,
  Trash2,
  Link2,
} from 'lucide-react';
import type { SourceConnectorStatus } from '../types/analytics';
import { parseBetboomPayload, type BetboomRawPayload } from '../../server/parsers/betboom';
import { parseOnexstavkaPayload, type OnexRawPayload } from '../../server/parsers/onexstavka';
import type { ImportedFeedBundle } from '../../server/parsers/aggregator';
import type { ParsedMatchEvent } from '../../server/parsers/types';

interface DataSourcesViewProps {
  sources: SourceConnectorStatus[];
  fetchedAtIso: string | null;
  isRefreshing: boolean;
  totalParsedMatches: number;
  importedFeeds: ImportedFeedBundle;
  customUrls: Partial<Record<'betboom' | '1xstavka', string>>;
  onRefresh: () => Promise<void>;
  onImportFeedEvents: (
    sourceId: 'betboom' | '1xstavka',
    events: ParsedMatchEvent[],
    endpointHost: string
  ) => void;
  onSaveCustomUrl: (sourceId: 'betboom' | '1xstavka', url: string) => void;
  onClearImportedFeed: (sourceId: 'betboom' | '1xstavka') => void;
}

const BROWSER_FEED_LINKS: Record<'betboom' | '1xstavka', { url: string; label: string }> = {
  '1xstavka': {
    url: 'https://1xstavka.ru/LiveFeed/Get1x2_VZip?sports=1&count=40&lng=ru&mode=4',
    label: 'Открыть JSON-фид 1xСтавка',
  },
  betboom: {
    url: 'https://betboom.ru/',
    label: 'Открыть сайт BetBoom',
  },
};

function parseImportedJsonText(
  sourceId: 'betboom' | '1xstavka',
  rawText: string
): ParsedMatchEvent[] {
  const parsed = JSON.parse(rawText) as unknown;
  if (sourceId === '1xstavka') {
    return parseOnexstavkaPayload(parsed as OnexRawPayload);
  }
  return parseBetboomPayload(parsed as BetboomRawPayload);
}

export const DataSourcesView: React.FC<DataSourcesViewProps> = ({
  sources,
  fetchedAtIso,
  isRefreshing,
  totalParsedMatches,
  importedFeeds,
  customUrls,
  onRefresh,
  onImportFeedEvents,
  onSaveCustomUrl,
  onClearImportedFeed,
}) => {
  const onlineCount = sources.filter((s) => s.status === 'online').length;
  const coreOnline = sources
    .filter((s) => s.id === 'fonbet' || s.id === 'flashscore')
    .some((s) => s.status === 'online');

  const [expandedSource, setExpandedSource] = useState<'betboom' | '1xstavka' | null>(null);
  const [jsonInputs, setJsonInputs] = useState<Record<'betboom' | '1xstavka', string>>({
    betboom: '',
    '1xstavka': '',
  });
  const [urlInputs, setUrlInputs] = useState<Record<'betboom' | '1xstavka', string>>({
    betboom: customUrls.betboom ?? '',
    '1xstavka': customUrls['1xstavka'] ?? '',
  });
  const [feedback, setFeedback] = useState<
    Partial<Record<'betboom' | '1xstavka', { ok: boolean; text: string }>>
  >({});
  const [busySource, setBusySource] = useState<'betboom' | '1xstavka' | null>(null);

  const handleApplyJson = (sourceId: 'betboom' | '1xstavka', rawText: string, hostLabel: string) => {
    const trimmed = rawText.trim();
    if (!trimmed) {
      setFeedback((prev) => ({
        ...prev,
        [sourceId]: { ok: false, text: 'Вставьте JSON-ответ ленты или выберите .json файл.' },
      }));
      return;
    }

    try {
      const events = parseImportedJsonText(sourceId, trimmed);
      if (events.length === 0) {
        setFeedback((prev) => ({
          ...prev,
          [sourceId]: {
            ok: false,
            text: 'JSON прочитан, но матчи с тоталами не найдены. Проверьте формат ответа.',
          },
        }));
        return;
      }

      onImportFeedEvents(sourceId, events, hostLabel);
      setJsonInputs((prev) => ({ ...prev, [sourceId]: '' }));
      setFeedback((prev) => ({
        ...prev,
        [sourceId]: {
          ok: true,
          text: `Успешно подключено ${events.length} матчей — котировки добавлены в анализ.`,
        },
      }));
    } catch {
      setFeedback((prev) => ({
        ...prev,
        [sourceId]: {
          ok: false,
          text: 'Не удалось разобрать JSON. Убедитесь, что скопирован полный ответ сервера.',
        },
      }));
    }
  };

  const handleFileUpload = (
    sourceId: 'betboom' | '1xstavka',
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      handleApplyJson(sourceId, content, `file:${file.name}`);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleFetchCustomUrl = async (sourceId: 'betboom' | '1xstavka') => {
    const rawUrl = urlInputs[sourceId].trim();
    if (!rawUrl) {
      onSaveCustomUrl(sourceId, '');
      setFeedback((prev) => ({
        ...prev,
        [sourceId]: { ok: true, text: 'Пользовательский URL очищен.' },
      }));
      return;
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(rawUrl);
    } catch {
      setFeedback((prev) => ({
        ...prev,
        [sourceId]: { ok: false, text: 'Укажите корректный HTTPS URL.' },
      }));
      return;
    }

    if (parsedUrl.protocol !== 'https:') {
      setFeedback((prev) => ({
        ...prev,
        [sourceId]: { ok: false, text: 'Разрешены только защищённые HTTPS-адреса.' },
      }));
      return;
    }

    setBusySource(sourceId);
    try {
      const ctrl = new AbortController();
      const timer = window.setTimeout(() => ctrl.abort(), 7000);
      const resp = await fetch(parsedUrl.toString(), {
        headers: { Accept: 'application/json' },
        signal: ctrl.signal,
      });
      window.clearTimeout(timer);

      if (!resp.ok) {
        setFeedback((prev) => ({
          ...prev,
          [sourceId]: { ok: false, text: `URL ответил HTTP ${resp.status}.` },
        }));
        return;
      }

      const text = await resp.text();
      onSaveCustomUrl(sourceId, parsedUrl.toString());
      handleApplyJson(sourceId, text, parsedUrl.host);
    } catch {
      setFeedback((prev) => ({
        ...prev,
        [sourceId]: {
          ok: false,
          text: 'Браузер не получил CORS-ответ от указанного URL. Используйте импорт JSON из вкладки.',
        },
      }));
    } finally {
      setBusySource(null);
    }
  };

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
                Основной поток ({coreOnline ? 'Фонбет + Flashscore активны' : 'Фонбет + Flashscore'})
                работает напрямую без прокси и полностью обеспечивает расчёт ТБ, live-счёт, xG и
                поиск Value. BetBoom и 1xСтавка — дополнительные источники сверки линии: если
                облачный сервер блокируется Cloudflare или региональным фильтром, их можно
                подключить в один клик через импорт JSON из вашего браузера или свой HTTPS-релей.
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
            <p className="text-slate-500 dark:text-slate-400">Основной контур</p>
            <p className="mt-0.5 text-lg font-semibold text-emerald-600 dark:text-emerald-400">
              {coreOnline ? 'Готов к ТБ' : 'Офлайн-кэш'}
            </p>
          </div>
        </div>
      </div>

      {/* 4 Source Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {sources.map((src) => {
          const isOnline = src.status === 'online';
          const isWaf = src.status === 'blocked_waf';
          const secondaryId: 'betboom' | '1xstavka' | null =
            src.id === 'betboom' || src.id === '1xstavka' ? src.id : null;
          const hasImported =
            secondaryId !== null && Boolean(importedFeeds[secondaryId]?.events.length);
          const isExpanded = secondaryId !== null && expandedSource === secondaryId;
          const fb = secondaryId !== null ? feedback[secondaryId] : undefined;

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
                          ? 'text-slate-500 dark:text-slate-400'
                          : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {isOnline ? (
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                    ) : isWaf ? (
                      <ShieldAlert className="w-4 h-4 shrink-0 text-amber-500" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                    )}
                    <span>
                      {isOnline
                        ? hasImported
                          ? 'Онлайн (импорт)'
                          : 'Онлайн'
                        : isWaf
                          ? 'Резерв · RU/WAF'
                          : 'Ошибка сети'}
                    </span>
                  </span>
                </div>

                <p className="mt-3 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {src.note}
                </p>

                {secondaryId && (
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedSource(isExpanded ? null : secondaryId)
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Upload className="w-3.5 h-3.5 text-sky-500 shrink-0" />
                      <span>
                        {isExpanded ? 'Скрыть настройку' : 'Подключить JSON / RU-релей'}
                      </span>
                    </button>

                    {hasImported && (
                      <button
                        type="button"
                        onClick={() => {
                          onClearImportedFeed(secondaryId);
                          setFeedback((prev) => ({
                            ...prev,
                            [secondaryId]: { ok: true, text: 'Импортированная линия удалена.' },
                          }));
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Trash2 className="w-3.5 h-3.5 shrink-0" />
                        <span>Сбросить</span>
                      </button>
                    )}
                  </div>
                )}

                {isExpanded && secondaryId && (
                  <div className="mt-3 pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <a
                        href={BROWSER_FEED_LINKS[secondaryId].url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-medium text-sky-600 dark:text-sky-400 hover:underline"
                      >
                        <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                        <span>{BROWSER_FEED_LINKS[secondaryId].label}</span>
                      </a>

                      <label className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap">
                        <Upload className="w-3.5 h-3.5 shrink-0" />
                        <span>Загрузить .json</span>
                        <input
                          type="file"
                          accept=".json,application/json"
                          className="sr-only"
                          onChange={(e) => handleFileUpload(secondaryId, e)}
                        />
                      </label>
                    </div>

                    <div className="space-y-1.5">
                      <textarea
                        rows={3}
                        value={jsonInputs[secondaryId]}
                        onChange={(e) =>
                          setJsonInputs((prev) => ({
                            ...prev,
                            [secondaryId]: e.target.value,
                          }))
                        }
                        placeholder={
                          secondaryId === '1xstavka'
                            ? 'Вставьте скопированный JSON ответа Get1x2_VZip...'
                            : 'Вставьте JSON событий BetBoom...'
                        }
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          handleApplyJson(
                            secondaryId,
                            jsonInputs[secondaryId],
                            'browser-json'
                          )
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-500 transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <span>Применить JSON</span>
                      </button>
                    </div>

                    <div className="pt-2 border-t border-slate-100 dark:border-slate-800/70 space-y-1.5">
                      <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        Или свой HTTPS-релей с CORS (необязательно)
                      </label>
                      <div className="flex items-center gap-2">
                        <input
                          type="url"
                          value={urlInputs[secondaryId]}
                          onChange={(e) =>
                            setUrlInputs((prev) => ({
                              ...prev,
                              [secondaryId]: e.target.value,
                            }))
                          }
                          placeholder="https://your-ru-relay.example/feed"
                          className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
                        />
                        <button
                          type="button"
                          disabled={busySource === secondaryId}
                          onClick={() => void handleFetchCustomUrl(secondaryId)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <Link2 className="w-3.5 h-3.5 shrink-0" />
                          <span>{busySource === secondaryId ? 'Загрузка...' : 'Загрузить'}</span>
                        </button>
                      </div>
                    </div>

                    {fb && (
                      <p
                        className={`text-xs ${
                          fb.ok
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {fb.text}
                      </p>
                    )}
                  </div>
                )}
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
