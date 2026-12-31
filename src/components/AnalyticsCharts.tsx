import { useState } from 'react';
import { formatCompactNumber, formatInteger } from '../utils/analyticsLogic';

export interface SeriesPoint {
  label: string;
  value: number;
  secondaryValue?: number;
  secondaryLabel?: string;
}

interface DualLineChartProps {
  title: string;
  currentLabel: string;
  previousLabel?: string;
  points: SeriesPoint[];
  emptyMessage?: string;
  valueFormatter?: (value: number) => string;
}

export function DualLineChart({
  title,
  currentLabel,
  previousLabel = 'Previous period',
  points,
  emptyMessage = 'No trend data available for the selected range.',
  valueFormatter = formatInteger,
}: DualLineChartProps) {
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);

  if (!points.length) {
    return (
      <div className="flex h-60 items-center justify-center border border-dashed border-[#66001F]/25 bg-[#FFEEDD]/60 px-6 text-center text-sm text-[#5C3A41]">
        {emptyMessage}
      </div>
    );
  }

  const width = 760;
  const height = 250;
  const padLeft = 48;
  const padRight = 18;
  const padTop = 18;
  const padBottom = 38;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const hasSecondary = points.some((p) => typeof p.secondaryValue === 'number');
  const maxVal = Math.max(
    1,
    ...points.map((p) => Math.max(p.value, p.secondaryValue ?? 0)),
  );
  // Nice rounded upper bound for grid ticks
  const yMax = Math.ceil((maxVal * 1.15) / (maxVal >= 10 ? 5 : 1)) * (maxVal >= 10 ? 5 : 1);

  const xFor = (idx: number) =>
    points.length === 1 ? padLeft + plotW / 2 : padLeft + (idx / (points.length - 1)) * plotW;
  const yFor = (val: number) => padTop + plotH - (Math.max(0, val) / yMax) * plotH;

  const currentPath = points
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${xFor(idx).toFixed(1)} ${yFor(p.value).toFixed(1)}`)
    .join(' ');

  const areaPath =
    points.length > 1
      ? `${currentPath} L ${xFor(points.length - 1).toFixed(1)} ${(padTop + plotH).toFixed(1)} L ${xFor(0).toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`
      : '';

  const secondaryPath = hasSecondary
    ? points
        .map(
          (p, idx) =>
            `${idx === 0 ? 'M' : 'L'} ${xFor(idx).toFixed(1)} ${yFor(p.secondaryValue ?? 0).toFixed(1)}`,
        )
        .join(' ')
    : '';

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => Math.round(yMax * t));
  const labelStride = Math.max(1, Math.ceil(points.length / 7));
  const activePoint = hoverIndex !== null ? points[hoverIndex] : null;

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[#5C3A41]">
        <div className="flex flex-wrap items-center gap-4">
          <span className="inline-flex items-center gap-1.5 font-medium text-[#231115]">
            <span className="inline-block h-0.5 w-4 bg-[#66001F]" aria-hidden="true" />
            {currentLabel}
          </span>
          {hasSecondary && (
            <span className="inline-flex items-center gap-1.5">
              <span
                className="inline-block h-0.5 w-4 border-t-2 border-dashed border-[#8E656F]"
                aria-hidden="true"
              />
              {previousLabel}
            </span>
          )}
        </div>
        {activePoint ? (
          <span className="font-mono text-[11px] tabular-nums text-[#231115]">
            {activePoint.label}: <strong>{valueFormatter(activePoint.value)}</strong>
            {hasSecondary && typeof activePoint.secondaryValue === 'number'
              ? ` · Prev: ${valueFormatter(activePoint.secondaryValue)}`
              : ''}
          </span>
        ) : (
          <span className="text-[11px] text-[#5C3A41]/80">Hover points for values</span>
        )}
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-auto w-full select-none overflow-visible"
        role="img"
        aria-label={title}
        onMouseLeave={() => setHoverIndex(null)}
      >
        <title>{title}</title>

        {/* Horizontal gridlines */}
        {yTicks.map((tick) => {
          const y = yFor(tick);
          return (
            <g key={tick}>
              <line
                x1={padLeft}
                x2={width - padRight}
                y1={y}
                y2={y}
                stroke="#66001F"
                strokeOpacity={tick === 0 ? 0.3 : 0.12}
                strokeWidth="1"
              />
              <text
                x={padLeft - 8}
                y={y + 3.5}
                textAnchor="end"
                fontSize="10"
                fill="#5C3A41"
                className="font-mono tabular-nums"
              >
                {formatCompactNumber(tick)}
              </text>
            </g>
          );
        })}

        {/* Area fill for current period */}
        {areaPath && <path d={areaPath} fill="#66001F" fillOpacity="0.08" />}

        {/* Previous period dashed line */}
        {secondaryPath && (
          <path
            d={secondaryPath}
            fill="none"
            stroke="#8E656F"
            strokeWidth="1.75"
            strokeDasharray="4 4"
            strokeLinejoin="round"
          />
        )}

        {/* Current period line */}
        <path
          d={currentPath}
          fill="none"
          stroke="#66001F"
          strokeWidth="2.25"
          strokeLinejoin="round"
          strokeLinecap="round"
        />

        {/* Hover guide line */}
        {hoverIndex !== null && (
          <line
            x1={xFor(hoverIndex)}
            x2={xFor(hoverIndex)}
            y1={padTop}
            y2={padTop + plotH}
            stroke="#66001F"
            strokeOpacity="0.3"
            strokeDasharray="2 3"
          />
        )}

        {/* Interactive hit targets & visible dots */}
        {points.map((point, idx) => {
          const cx = xFor(idx);
          const cy = yFor(point.value);
          const isHovered = hoverIndex === idx;
          const showDot = points.length <= 31 || isHovered;
          const showLabel = idx === 0 || idx === points.length - 1 || idx % labelStride === 0;
          return (
            <g key={`${point.label}-${idx}`}>
              {showDot && (
                <circle
                  cx={cx}
                  cy={cy}
                  r={isHovered ? 4.5 : 2.25}
                  fill={isHovered ? '#66001F' : '#FFEEDD'}
                  stroke="#66001F"
                  strokeWidth="1.75"
                />
              )}
              {showLabel && (
                <text
                  x={cx}
                  y={height - 12}
                  textAnchor={
                    idx === 0 ? 'start' : idx === points.length - 1 ? 'end' : 'middle'
                  }
                  fontSize="10"
                  fill="#5C3A41"
                  className="font-mono"
                >
                  {point.label}
                </text>
              )}
              <rect
                x={Math.max(padLeft, cx - plotW / Math.max(2, points.length * 2))}
                y={padTop}
                width={Math.max(12, plotW / Math.max(1, points.length))}
                height={plotH}
                fill="transparent"
                onMouseEnter={() => setHoverIndex(idx)}
              />
            </g>
          );
        })}
      </svg>
    </div>
  );
}

interface BarTrendChartProps {
  title: string;
  points: Array<{ label: string; value: number }>;
  emptyMessage?: string;
}

export function BarTrendChart({
  title,
  points,
  emptyMessage = 'No monthly data recorded yet.',
}: BarTrendChartProps) {
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);

  if (!points.length) {
    return (
      <div className="flex h-60 items-center justify-center border border-dashed border-[#66001F]/25 bg-[#FFEEDD]/60 px-6 text-center text-sm text-[#5C3A41]">
        {emptyMessage}
      </div>
    );
  }

  const width = 760;
  const height = 240;
  const padLeft = 48;
  const padRight = 18;
  const padTop = 20;
  const padBottom = 38;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const maxVal = Math.max(1, ...points.map((p) => p.value));
  const yMax = Math.ceil((maxVal * 1.15) / (maxVal >= 10 ? 5 : 1)) * (maxVal >= 10 ? 5 : 1);
  const slotW = plotW / points.length;
  const barW = Math.min(38, Math.max(10, slotW * 0.58));
  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => Math.round(yMax * t));
  const activePoint = hoverIndex !== null ? points[hoverIndex] : null;

  return (
    <div>
      <div className="mb-3 flex items-center justify-between text-xs text-[#5C3A41]">
        <span className="font-medium text-[#231115]">Monthly totals (last 12 months)</span>
        <span className="font-mono text-[11px] tabular-nums text-[#231115]">
          {activePoint
            ? `${activePoint.label}: ${formatInteger(activePoint.value)}`
            : 'Hover a bar for totals'}
        </span>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-auto w-full select-none"
        role="img"
        aria-label={title}
        onMouseLeave={() => setHoverIndex(null)}
      >
        <title>{title}</title>

        {yTicks.map((tick) => {
          const y = padTop + plotH - (tick / yMax) * plotH;
          return (
            <g key={tick}>
              <line
                x1={padLeft}
                x2={width - padRight}
                y1={y}
                y2={y}
                stroke="#66001F"
                strokeOpacity={tick === 0 ? 0.3 : 0.12}
                strokeWidth="1"
              />
              <text
                x={padLeft - 8}
                y={y + 3.5}
                textAnchor="end"
                fontSize="10"
                fill="#5C3A41"
                className="font-mono tabular-nums"
              >
                {formatCompactNumber(tick)}
              </text>
            </g>
          );
        })}

        {points.map((point, idx) => {
          const barH = Math.max(0, (point.value / yMax) * plotH);
          const x = padLeft + idx * slotW + (slotW - barW) / 2;
          const y = padTop + plotH - barH;
          const isHovered = hoverIndex === idx;
          return (
            <g
              key={`${point.label}-${idx}`}
              onMouseEnter={() => setHoverIndex(idx)}
            >
              <rect
                x={x}
                y={y}
                width={barW}
                height={barH}
                rx="1"
                fill={isHovered ? '#490016' : '#66001F'}
                fillOpacity={isHovered ? 1 : 0.88}
              />
              <text
                x={x + barW / 2}
                y={height - 12}
                textAnchor="middle"
                fontSize="10"
                fill="#5C3A41"
                className="font-mono"
              >
                {point.label}
              </text>
              <rect
                x={padLeft + idx * slotW}
                y={padTop}
                width={slotW}
                height={plotH}
                fill="transparent"
              />
            </g>
          );
        })}
      </svg>
    </div>
  );
}

interface HorizontalDistributionChartProps {
  items: Array<{
    label: string;
    value: number;
    sharePercent: number;
    meta?: string;
  }>;
  emptyMessage?: string;
  barColors?: string[];
}

const DEFAULT_BAR_COLORS = ['#66001F', '#8A2B45', '#A95569', '#C07C8B', '#D3A2AA'];

export function HorizontalDistributionChart({
  items,
  emptyMessage = 'No breakdown data available for this period.',
  barColors = DEFAULT_BAR_COLORS,
}: HorizontalDistributionChartProps) {
  if (!items.length) {
    return (
      <div className="flex min-h-[120px] items-center justify-center border border-dashed border-[#66001F]/25 bg-[#FFEEDD]/60 px-4 py-6 text-center text-sm text-[#5C3A41]">
        {emptyMessage}
      </div>
    );
  }

  const maxShare = Math.max(1, ...items.map((item) => item.sharePercent));

  return (
    <ul className="space-y-3">
      {items.map((item, idx) => {
        const widthPct = Math.max(2, Math.min(100, (item.sharePercent / maxShare) * 100));
        const fill = barColors[idx % barColors.length];
        return (
          <li key={`${item.label}-${idx}`}>
            <div className="mb-1 flex items-baseline justify-between gap-2 text-xs">
              <span className="truncate font-medium text-[#231115]">{item.label}</span>
              <span className="shrink-0 font-mono tabular-nums text-[#5C3A41]">
                {formatInteger(item.value)} · {item.sharePercent.toFixed(1)}%
                {item.meta ? ` · ${item.meta}` : ''}
              </span>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-[2px] bg-[#66001F]/10">
              <div
                className="h-full rounded-[2px] transition-all duration-300"
                style={{ width: `${widthPct}%`, backgroundColor: fill }}
              />
            </div>
          </li>
        );
      })}
    </ul>
  );
}
