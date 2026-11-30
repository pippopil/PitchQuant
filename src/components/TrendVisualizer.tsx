import React, { useMemo, useState } from 'react';
import type { TrendPoint } from '../types/analytics';

interface TrendVisualizerProps {
  trendHistory: TrendPoint[];
  homeName: string;
  awayName: string;
  isLive: boolean;
}

export const TrendVisualizer: React.FC<TrendVisualizerProps> = ({
  trendHistory,
  homeName,
  awayName,
  isLive,
}) => {
  const [mode, setMode] = useState<'prob' | 'xg'>('prob');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const points = useMemo(() => {
    if (trendHistory.length === 0) {
      return [
        { minute: 0, modelOver25Prob: 50, marketOver25Implied: 50, cumulativeXG: 0, tempoIndex: 50 },
      ];
    }
    if (trendHistory.length === 1) {
      const p = trendHistory[0];
      return [p, { ...p, minute: Math.max(15, p.minute + 15) }];
    }
    return trendHistory;
  }, [trendHistory]);

  const width = 640;
  const height = 210;
  const padLeft = 40;
  const padRight = 18;
  const padTop = 18;
  const padBottom = 28;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const minMinute = points[0].minute;
  const maxMinute = Math.max(minMinute + 10, points[points.length - 1].minute, isLive ? 90 : 15);

  const maxXG = useMemo(() => {
    const peak = Math.max(...points.map((p) => p.cumulativeXG), 2.5);
    return Math.ceil(peak * 2) / 2;
  }, [points]);

  const xFor = (min: number) =>
    padLeft + ((min - minMinute) / Math.max(1, maxMinute - minMinute)) * plotW;

  const yForProb = (prob: number) =>
    padTop + (1 - Math.max(0, Math.min(100, prob)) / 100) * plotH;

  const yForXG = (xg: number) =>
    padTop + (1 - Math.max(0, Math.min(maxXG, xg)) / maxXG) * plotH;

  const modelPath = useMemo(() => {
    return points
      .map((p, idx) => {
        const x = xFor(p.minute);
        const y = mode === 'prob' ? yForProb(p.modelOver25Prob) : yForXG(p.cumulativeXG);
        return `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join(' ');
  }, [points, mode, maxXG]);

  const marketPath = useMemo(() => {
    return points
      .map((p, idx) => {
        const x = xFor(p.minute);
        const y =
          mode === 'prob' ? yForProb(p.marketOver25Implied) : yForProb(p.tempoIndex);
        return `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join(' ');
  }, [points, mode]);

  const activePoint = hoverIdx !== null ? points[hoverIdx] : points[points.length - 1];

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Динамика трендов · {homeName} — {awayName}
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
            {mode === 'prob'
              ? `Модель ТБ 2.5: ${activePoint.modelOver25Prob.toFixed(1)}% · Линия БК: ${activePoint.marketOver25Implied.toFixed(1)}%`
              : `Накопленный xG: ${activePoint.cumulativeXG.toFixed(2)} · Индекс темпа: ${activePoint.tempoIndex}/100`}
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80">
          <button
            type="button"
            onClick={() => setMode('prob')}
            className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              mode === 'prob'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            Вероятность ТБ 2.5
          </button>
          <button
            type="button"
            onClick={() => setMode('xg')}
            className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              mode === 'xg'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            xG и темп игры
          </button>
        </div>
      </div>

      <div className="relative w-full overflow-hidden">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-auto block"
          role="img"
          aria-label="График тренда вероятности ТБ 2.5 и xG"
        >
          {/* Horizontal grid lines */}
          {[0, 25, 50, 75, 100].map((tick) => {
            const y = padTop + (1 - tick / 100) * plotH;
            const label =
              mode === 'prob' ? `${tick}%` : `${((tick / 100) * maxXG).toFixed(1)}`;
            return (
              <g key={tick}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={width - padRight}
                  y2={y}
                  className="stroke-slate-200 dark:stroke-slate-800"
                  strokeDasharray={tick === 50 ? '4 4' : undefined}
                  strokeWidth="1"
                />
                <text
                  x={padLeft - 6}
                  y={y + 3.5}
                  textAnchor="end"
                  className="fill-slate-400 dark:fill-slate-500 text-[10px] font-mono"
                >
                  {label}
                </text>
              </g>
            );
          })}

          {/* Secondary / Market implied line */}
          <path
            d={marketPath}
            fill="none"
            className="stroke-slate-400 dark:stroke-slate-500"
            strokeWidth="1.75"
            strokeDasharray="5 4"
          />

          {/* Primary Model / xG line */}
          <path
            d={modelPath}
            fill="none"
            className={mode === 'prob' ? 'stroke-emerald-500' : 'stroke-sky-400'}
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* Interactive nodes and goal markers */}
          {points.map((p, idx) => {
            const cx = xFor(p.minute);
            const cy = mode === 'prob' ? yForProb(p.modelOver25Prob) : yForXG(p.cumulativeXG);
            const isHovered = hoverIdx === idx;
            return (
              <g key={`${p.minute}-${idx}`}>
                {p.goalEvent && (
                  <g>
                    <line
                      x1={cx}
                      y1={padTop}
                      x2={cx}
                      y2={height - padBottom}
                      className="stroke-amber-500/40"
                      strokeWidth="1"
                      strokeDasharray="2 2"
                    />
                    <circle cx={cx} cy={padTop + 4} r="3.5" className="fill-amber-400" />
                  </g>
                )}
                <circle
                  cx={cx}
                  cy={cy}
                  r={isHovered ? 5 : 3}
                  className={
                    mode === 'prob'
                      ? 'fill-emerald-500 stroke-white dark:stroke-[#111827]'
                      : 'fill-sky-400 stroke-white dark:stroke-[#111827]'
                  }
                  strokeWidth="1.5"
                />
                <rect
                  x={cx - 14}
                  y={padTop}
                  width="28"
                  height={plotH}
                  fill="transparent"
                  className="cursor-crosshair"
                  onMouseEnter={() => setHoverIdx(idx)}
                  onMouseLeave={() => setHoverIdx(null)}
                />
              </g>
            );
          })}

          {/* X-axis minute ticks */}
          {[0, 30, 45, 60, 75, 90].map((m) => {
            if (m < minMinute || m > maxMinute) return null;
            const x = xFor(m);
            return (
              <text
                key={m}
                x={x}
                y={height - 8}
                textAnchor="middle"
                className="fill-slate-400 dark:fill-slate-500 text-[10px] font-mono"
              >
                {m}′
              </text>
            );
          })}
        </svg>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-5 text-xs text-slate-500 dark:text-slate-400">
        <span className="inline-flex items-center gap-1.5">
          <span
            className={`inline-block w-3 h-0.5 ${
              mode === 'prob' ? 'bg-emerald-500' : 'bg-sky-400'
            }`}
          />
          {mode === 'prob' ? 'ML-модель ТБ 2.5' : 'Накопленный xG'}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block w-3 h-0.5 border-t border-dashed border-slate-400" />
          {mode === 'prob' ? 'Котировка букмекера' : 'Индекс темпа (0–100)'}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block w-2 h-2 rounded-full bg-amber-400" />
          Гол в матче
        </span>
      </div>
    </div>
  );
};
