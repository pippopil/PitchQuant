import React, { useState } from 'react';
import { X } from 'lucide-react';
import type { FootballMatch } from '../types/analytics';

interface CustomMatchModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAddMatch: (match: FootballMatch) => void;
}

export const CustomMatchModal: React.FC<CustomMatchModalProps> = ({
  isOpen,
  onClose,
  onAddMatch,
}) => {
  const [league, setLeague] = useState('Лига чемпионов');
  const [homeName, setHomeName] = useState('');
  const [awayName, setAwayName] = useState('');
  const [homeXG, setHomeXG] = useState('1.85');
  const [awayXG, setAwayXG] = useState('1.42');
  const [homeXGA, setHomeXGA] = useState('0.98');
  const [awayXGA, setAwayXGA] = useState('1.25');
  const [over25Odds, setOver25Odds] = useState('1.82');
  const [under25Odds, setUnder25Odds] = useState('2.04');
  const [isLive, setIsLive] = useState(false);
  const [minute, setMinute] = useState('35');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const hName = homeName.trim();
    const aName = awayName.trim();
    if (hName.length < 2 || aName.length < 2) {
      setErrorMsg('Введите названия обеих команд (минимум 2 символа).');
      return;
    }

    const hXG = Number(homeXG);
    const aXG = Number(awayXG);
    const hXGA = Number(homeXGA);
    const aXGA = Number(awayXGA);
    const o25 = Number(over25Odds);
    const u25 = Number(under25Odds);
    const min = isLive ? Math.max(1, Math.min(89, Number(minute) || 35)) : 0;

    if (
      !Number.isFinite(hXG) ||
      !Number.isFinite(aXG) ||
      !Number.isFinite(o25) ||
      !Number.isFinite(u25) ||
      o25 < 1.02 ||
      u25 < 1.02
    ) {
      setErrorMsg('Проверьте корректность числовых показателей xG и коэффициентов.');
      return;
    }

    const id = `custom-${Date.now()}`;
    const newMatch: FootballMatch = {
      id,
      league: league.trim() || 'Пользовательский расчёт',
      kickoffTime: isLive ? `Live ${min}′` : 'Сегодня',
      status: isLive ? 'live' : 'prematch',
      weatherNote: 'Ручной ввод параметров',
      homeTeam: {
        name: hName,
        shortName: hName.slice(0, 3).toUpperCase(),
        xgFor90: hXG,
        xgAgainst90: hXGA,
        goalsFor90: hXG,
        goalsAgainst90: hXGA,
        shotsOnTarget90: 4.8,
        bigChances90: 2.3,
        ppda: 9.8,
        possessionAvg: 54,
        over25Rate: 62,
        formLast5: ['W', 'D', 'W', 'W', 'L'],
      },
      awayTeam: {
        name: aName,
        shortName: aName.slice(0, 3).toUpperCase(),
        xgFor90: aXG,
        xgAgainst90: aXGA,
        goalsFor90: aXG,
        goalsAgainst90: aXGA,
        shotsOnTarget90: 4.3,
        bigChances90: 1.9,
        ppda: 10.6,
        possessionAvg: 48,
        over25Rate: 58,
        formLast5: ['W', 'L', 'D', 'W', 'D'],
      },
      live: {
        minute: min,
        homeGoals: 0,
        awayGoals: 0,
        homeXG: isLive ? Number(((hXG * min) / 90).toFixed(2)) : 0,
        awayXG: isLive ? Number(((aXG * min) / 90).toFixed(2)) : 0,
        homeShotsOnTarget: isLive ? 3 : 0,
        awayShotsOnTarget: isLive ? 2 : 0,
        homeDangerousAttacks: isLive ? 22 : 0,
        awayDangerousAttacks: isLive ? 18 : 0,
        homeCorners: isLive ? 3 : 0,
        awayCorners: isLive ? 2 : 0,
        possessionHome: 53,
        redCardsHome: 0,
        redCardsAway: 0,
      },
      bookmakerLines: [
        { line: 1.5, overOdds: Number((o25 * 0.68).toFixed(2)), underOdds: Number((u25 * 1.68).toFixed(2)) },
        { line: 2.5, overOdds: o25, underOdds: u25 },
        { line: 3.5, overOdds: Number((o25 * 1.62).toFixed(2)), underOdds: Number((u25 * 0.69).toFixed(2)) },
      ],
      trendHistory: [
        {
          minute: min,
          modelOver25Prob: 56,
          marketOver25Implied: Number(((1 / o25) * 100).toFixed(1)),
          cumulativeXG: isLive ? Number((((hXG + aXG) * min) / 90).toFixed(2)) : 0,
          tempoIndex: 62,
        },
      ],
    };

    onAddMatch(newMatch);
    setHomeName('');
    setAwayName('');
    setErrorMsg(null);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4">
      <div className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Новый расчёт матча (Прематч / Live)
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть окно добавления матча"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="cm-league" className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
              Турнир / Лига
            </label>
            <input
              id="cm-league"
              type="text"
              value={league}
              onChange={(e) => setLeague(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="cm-home" className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
                Команда хозяев
              </label>
              <input
                id="cm-home"
                type="text"
                placeholder="Например: Наполи"
                value={homeName}
                onChange={(e) => setHomeName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label htmlFor="cm-away" className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
                Команда гостей
              </label>
              <input
                id="cm-away"
                type="text"
                placeholder="Например: Милан"
                value={awayName}
                onChange={(e) => setAwayName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label htmlFor="cm-hxg" className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                xG Хозяева
              </label>
              <input
                id="cm-hxg"
                type="number"
                step="0.05"
                value={homeXG}
                onChange={(e) => setHomeXG(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5 py-1.5 text-sm font-mono text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label htmlFor="cm-axg" className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                xG Гости
              </label>
              <input
                id="cm-axg"
                type="number"
                step="0.05"
                value={awayXG}
                onChange={(e) => setAwayXG(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5 py-1.5 text-sm font-mono text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label htmlFor="cm-o25" className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                КФ ТБ 2.5
              </label>
              <input
                id="cm-o25"
                type="number"
                step="0.01"
                value={over25Odds}
                onChange={(e) => setOver25Odds(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5 py-1.5 text-sm font-mono text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label htmlFor="cm-u25" className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                КФ ТМ 2.5
              </label>
              <input
                id="cm-u25"
                type="number"
                step="0.01"
                value={under25Odds}
                onChange={(e) => setUnder25Odds(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5 py-1.5 text-sm font-mono text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="cm-hxga" className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                xGA Хозяева (пропущ.)
              </label>
              <input
                id="cm-hxga"
                type="number"
                step="0.05"
                value={homeXGA}
                onChange={(e) => setHomeXGA(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5 py-1.5 text-sm font-mono text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label htmlFor="cm-axga" className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                xGA Гости (пропущ.)
              </label>
              <input
                id="cm-axga"
                type="number"
                step="0.05"
                value={awayXGA}
                onChange={(e) => setAwayXGA(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5 py-1.5 text-sm font-mono text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="flex items-center justify-between pt-1">
            <label className="inline-flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={isLive}
                onChange={(e) => setIsLive(e.target.checked)}
                className="rounded border-slate-600"
              />
              <span>Запустить как Live-матч</span>
            </label>

            {isLive && (
              <div className="flex items-center gap-2">
                <label htmlFor="cm-min" className="text-xs text-slate-500 dark:text-slate-400">
                  Минута:
                </label>
                <input
                  id="cm-min"
                  type="number"
                  min={1}
                  max={89}
                  value={minute}
                  onChange={(e) => setMinute(e.target.value)}
                  className="w-20 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5 py-1 text-sm font-mono text-slate-900 dark:text-slate-100"
                />
              </div>
            )}
          </div>

          {errorMsg && (
            <p className="text-xs text-rose-500 font-medium">{errorMsg}</p>
          )}

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              Отмена
            </button>
            <button
              type="submit"
              className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-500 cursor-pointer"
            >
              Рассчитать матч
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
