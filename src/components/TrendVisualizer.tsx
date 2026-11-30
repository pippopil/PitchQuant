import React, { useId, useMemo, useState } from 'react';
import {
  area as d3Area,
  bisector,
  curveMonotoneX,
  line as d3Line,
  max as d3Max,
  scaleLinear,
} from 'd3';
import type { TrendPoint } from '../types/analytics';

interface TrendVisualizerProps {
  trendHistory: TrendPoint[];
  homeName: string;
  awayName: string;
  isLive: boolean;
}

interface EnrichedTrendPoint extends TrendPoint {
  modelUnder25Prob: number;
}

const SVG_WIDTH = 680;
const SVG_HEIGHT = 230;
const PAD_LEFT = 42;
const PAD_RIGHT = 20;
const PAD_TOP = 18;
const PAD_BOTTOM = 28;
const PLOT_W = SVG_WIDTH - PAD_LEFT - PAD_RIGHT;
const PLOT_H = SVG_HEIGHT - PAD_TOP - PAD_BOTTOM;

export const TrendVisualizer: React.FC<TrendVisualizerProps> = ({
  trendHistory,
  homeName,
  awayName,
  isLive,
}) => {
  const [mode, setMode] = useState<'prob' | 'xg'>('prob');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const gradId = useId().replace(/:/g, '');

  const points: EnrichedTrendPoint[] = useMemo(() => {
    const base =
      trendHistory.length === 0
        ? [
            {
              minute: 0,
              modelOver25Prob: 50,
              marketOver25Implied: 50,
              cumulativeXG: 0,
              tempoIndex: 50,
            },
          ]
        : trendHistory.length === 1
          ? [
              trendHistory[0],
              { ...trendHistory[0], minute: Math.max(15, trendHistory[0].minute + 15) },
            ]
          : trendHistory;

    return [...base]
      .sort((a, b) => a.minute - b.minute)
      .map((p) => ({
        ...p,
        modelUnder25Prob: Number(Math.max(0, Math.min(100, 100 - p.modelOver25Prob)).toFixed(1)),
      }));
  }, [trendHistory]);

  const minMinute = points[0].minute;
  const maxMinute = Math.max(
    minMinute + 10,
    points[points.length - 1].minute,
    isLive ? 90 : 15
  );

  const maxXG = useMemo(() => {
    const peak = d3Max(points, (d) => d.cumulativeXG) ?? 2.5;
    return Math.max(2.5, Math.ceil(peak * 2) / 2);
  }, [points]);

  const xScale = useMemo(
    () =>
      scaleLinear()
        .domain([minMinute, maxMinute])
        .range([PAD_LEFT, PAD_LEFT + PLOT_W]),
    [minMinute, maxMinute]
  );

  const yProbScale = useMemo(
    () =>
      scaleLinear()
        .domain([0, 100])
        .range([PAD_TOP + PLOT_H, PAD_TOP]),
    []
  );

  const yXgScale = useMemo(
    () =>
      scaleLinear()
        .domain([0, maxXG])
        .range([PAD_TOP + PLOT_H, PAD_TOP]),
    [maxXG]
  );

  const paths = useMemo(() => {
    const curve = curveMonotoneX;

    const overLineGen = d3Line<EnrichedTrendPoint>()
      .x((d) => xScale(d.minute))
      .y((d) => yProbScale(d.modelOver25Prob))
      .curve(curve);

    const overAreaGen = d3Area<EnrichedTrendPoint>()
      .x((d) => xScale(d.minute))
      .y0(yProbScale(0))
      .y1((d) => yProbScale(d.modelOver25Prob))
      .curve(curve);

    const underLineGen = d3Line<EnrichedTrendPoint>()
      .x((d) => xScale(d.minute))
      .y((d) => yProbScale(d.modelUnder25Prob))
      .curve(curve);

    const marketLineGen = d3Line<EnrichedTrendPoint>()
      .x((d) => xScale(d.minute))
      .y((d) => yProbScale(d.marketOver25Implied))
      .curve(curve);

    const xgLineGen = d3Line<EnrichedTrendPoint>()
      .x((d) => xScale(d.minute))
      .y((d) => yXgScale(d.cumulativeXG))
      .curve(curve);

    const xgAreaGen = d3Area<EnrichedTrendPoint>()
      .x((d) => xScale(d.minute))
      .y0(yXgScale(0))
      .y1((d) => yXgScale(d.cumulativeXG))
      .curve(curve);

    const tempoLineGen = d3Line<EnrichedTrendPoint>()
      .x((d) => xScale(d.minute))
      .y((d) => yProbScale(d.tempoIndex))
      .curve(curve);

    return {
      overLine: overLineGen(points) ?? '',
      overArea: overAreaGen(points) ?? '',
      underLine: underLineGen(points) ?? '',
      marketLine: marketLineGen(points) ?? '',
      xgLine: xgLineGen(points) ?? '',
      xgArea: xgAreaGen(points) ?? '',
      tempoLine: tempoLineGen(points) ?? '',
    };
  }, [points, xScale, yProbScale, yXgScale]);

  const minuteBisector = useMemo(
    () => bisector<EnrichedTrendPoint, number>((d) => d.minute).center,
    []
  );

  const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width) return;
    const svgX = ((e.clientX - rect.left) / rect.width) * SVG_WIDTH;
    const clampedX = Math.max(PAD_LEFT, Math.min(PAD_LEFT + PLOT_W, svgX));
    const hoveredMin = xScale.invert(clampedX);
    const idx = Math.max(0, Math.min(points.length - 1, minuteBisector(points, hoveredMin)));
    setHoverIdx(idx);
  };

  const activePoint = hoverIdx !== null ? points[hoverIdx] : points[points.length - 1];
  const activeX = xScale(activePoint.minute);

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Динамика вероятности ТБ / ТМ (D3) · {homeName} — {awayName}
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums font-mono">
            {mode === 'prob'
              ? `${activePoint.minute}′ · ТБ 2.5: ${activePoint.modelOver25Prob.toFixed(1)}% · ТМ 2.5: ${activePoint.modelUnder25Prob.toFixed(1)}% · Линия БК (ТБ): ${activePoint.marketOver25Implied.toFixed(1)}%`
              : `${activePoint.minute}′ · Накопленный xG: ${activePoint.cumulativeXG.toFixed(2)} · Индекс темпа: ${activePoint.tempoIndex}/100`}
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
            Вероятность ТБ / ТМ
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
          viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
          className="w-full h-auto block select-none cursor-crosshair"
          role="img"
          aria-label="График D3 динамики вероятности ТБ, ТМ и накопленного xG"
          onPointerMove={handleSvgPointerMove}
          onPointerLeave={() => setHoverIdx(null)}
        >
          <defs>
            <linearGradient id={`overArea-${gradId}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#10b981" stopOpacity="0.22" />
              <stop offset="100%" stopColor="#10b981" stopOpacity="0.01" />
            </linearGradient>
            <linearGradient id={`xgArea-${gradId}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.24" />
              <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.01" />
            </linearGradient>
          </defs>

          {/* Horizontal D3 grid ticks */}
          {[0, 25, 50, 75, 100].map((tick) => {
            const y = yProbScale(tick);
            const label =
              mode === 'prob' ? `${tick}%` : `${((tick / 100) * maxXG).toFixed(1)}`;
            return (
              <g key={tick}>
                <line
                  x1={PAD_LEFT}
                  y1={y}
                  x2={SVG_WIDTH - PAD_RIGHT}
                  y2={y}
                  className="stroke-slate-200 dark:stroke-slate-800"
                  strokeDasharray={tick === 50 ? '4 4' : undefined}
                  strokeWidth="1"
                />
                <text
                  x={PAD_LEFT - 7}
                  y={y + 3.5}
                  textAnchor="end"
                  className="fill-slate-400 dark:fill-slate-500 text-[10px] font-mono"
                >
                  {label}
                </text>
              </g>
            );
          })}

          {mode === 'prob' ? (
            <>
              <path d={paths.overArea} fill={`url(#overArea-${gradId})`} />
              <path
                d={paths.underLine}
                fill="none"
                className="stroke-slate-400 dark:stroke-slate-500"
                strokeWidth="1.6"
                strokeOpacity="0.75"
              />
              <path
                d={paths.marketLine}
                fill="none"
                className="stroke-sky-400"
                strokeWidth="1.75"
                strokeDasharray="5 4"
              />
              <path
                d={paths.overLine}
                fill="none"
                className="stroke-emerald-500"
                strokeWidth="2.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </>
          ) : (
            <>
              <path d={paths.xgArea} fill={`url(#xgArea-${gradId})`} />
              <path
                d={paths.tempoLine}
                fill="none"
                className="stroke-slate-400 dark:stroke-slate-500"
                strokeWidth="1.75"
                strokeDasharray="5 4"
              />
              <path
                d={paths.xgLine}
                fill="none"
                className="stroke-sky-400"
                strokeWidth="2.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </>
          )}

          {/* Goal event annotations */}
          {points.map((p, idx) => {
            if (!p.goalEvent) return null;
            const gx = xScale(p.minute);
            return (
              <g key={`goal-${p.minute}-${idx}`}>
                <line
                  x1={gx}
                  y1={PAD_TOP}
                  x2={gx}
                  y2={SVG_HEIGHT - PAD_BOTTOM}
                  className="stroke-amber-500/45"
                  strokeWidth="1"
                  strokeDasharray="2 2"
                />
                <circle cx={gx} cy={PAD_TOP + 5} r="3.5" className="fill-amber-400" />
              </g>
            );
          })}

          {/* Crosshair on active/hovered minute */}
          {hoverIdx !== null && (
            <line
              x1={activeX}
              y1={PAD_TOP}
              x2={activeX}
              y2={SVG_HEIGHT - PAD_BOTTOM}
              className="stroke-slate-400/60 dark:stroke-slate-500/60"
              strokeWidth="1"
              strokeDasharray="3 3"
            />
          )}

          {/* Data nodes */}
          {points.map((p, idx) => {
            const cx = xScale(p.minute);
            const isHovered = hoverIdx === idx;
            if (mode === 'prob') {
              return (
                <g key={`pt-${p.minute}-${idx}`}>
                  <circle
                    cx={cx}
                    cy={yProbScale(p.modelUnder25Prob)}
                    r={isHovered ? 4 : 2.2}
                    className="fill-slate-400 stroke-white dark:stroke-[#111827]"
                    strokeWidth="1.2"
                  />
                  <circle
                    cx={cx}
                    cy={yProbScale(p.modelOver25Prob)}
                    r={isHovered ? 5.5 : 3.2}
                    className="fill-emerald-500 stroke-white dark:stroke-[#111827]"
                    strokeWidth="1.5"
                  />
                </g>
              );
            }
            return (
              <circle
                key={`xg-${p.minute}-${idx}`}
                cx={cx}
                cy={yXgScale(p.cumulativeXG)}
                r={isHovered ? 5.5 : 3.2}
                className="fill-sky-400 stroke-white dark:stroke-[#111827]"
                strokeWidth="1.5"
              />
            );
          })}

          {/* X-axis minute ticks */}
          {[0, 15, 30, 45, 60, 75, 90].map((m) => {
            if (m < minMinute || m > maxMinute) return null;
            const x = xScale(m);
            return (
              <text
                key={m}
                x={x}
                y={SVG_HEIGHT - 8}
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
        {mode === 'prob' ? (
          <>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block w-3 h-0.5 bg-emerald-500" />
              <span>ТБ 2.5 (модель)</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block w-3 h-0.5 bg-slate-400" />
              <span>ТМ 2.5 (модель)</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block w-3 h-0.5 border-t border-dashed border-sky-400" />
              <span>Котировка БК (ТБ)</span>
            </span>
          </>
        ) : (
          <>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block w-3 h-0.5 bg-sky-400" />
              <span>Накопленный xG</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block w-3 h-0.5 border-t border-dashed border-slate-400" />
              <span>Индекс темпа (0–100)</span>
            </span>
          </>
        )}
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block w-2 h-2 rounded-full bg-amber-400" />
          <span>Гол в матче</span>
        </span>
      </div>
    </div>
  );
};
