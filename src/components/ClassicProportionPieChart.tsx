import React, { useMemo, useState } from 'react';

export interface ProportionPieSlice {
  label: string;
  value: number;
  color?: string;
}

export interface ClassicProportionPieChartProps {
  title: string;
  slices: ProportionPieSlice[];
  combineSmallBelowPct?: number;
  otherLabel?: string;
  emptyText?: string;
  height?: number;
  className?: string;
}

const MUTED_PASTEL_PALETTE = [
  '#8BA4C0', // muted steel blue
  '#9EBD77', // sage green
  '#D6C67D', // muted gold / ochre
  '#E0A27A', // soft terracotta
  '#C18460', // warm clay brown
  '#96AEC5', // slate powder blue
  '#ACC48C', // soft moss green
  '#D5A989', // dusty peach
];

const OTHER_GREY = '#D5D7DA';

interface ComputedSlice {
  label: string;
  value: number;
  pct: number;
  color: string;
  startAngle: number;
  endAngle: number;
  midAngle: number;
  isRight: boolean;
  anchorX: number;
  anchorY: number;
  line1Y: number;
  line2Y: number;
  textAnchor: 'start' | 'end' | 'middle';
}

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = (angleDeg * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describePieSlice(
  cx: number,
  cy: number,
  r: number,
  startAngleDeg: number,
  endAngleDeg: number
): string {
  const start = polarToCartesian(cx, cy, r, startAngleDeg);
  const end = polarToCartesian(cx, cy, r, endAngleDeg);
  const largeArc = endAngleDeg - startAngleDeg > 180 ? 1 : 0;
  return [
    `M ${cx.toFixed(2)} ${cy.toFixed(2)}`,
    `L ${start.x.toFixed(2)} ${start.y.toFixed(2)}`,
    `A ${r} ${r} 0 ${largeArc} 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`,
    'Z',
  ].join(' ');
}

export const ClassicProportionPieChart: React.FC<ClassicProportionPieChartProps> = ({
  title,
  slices,
  combineSmallBelowPct = 1.4,
  otherLabel = 'other',
  emptyText = 'No chart data recorded yet',
  height = 300,
  className = '',
}) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const viewWidth = 460;
  const viewHeight = 320;
  const cx = 230;
  const cy = 162;
  const radius = 104;
  const labelRadius = 117;

  const { computedSlices, totalValue } = useMemo(() => {
    const valid = slices
      .filter((s) => Number.isFinite(s.value) && s.value > 0 && s.label.trim().length > 0)
      .map((s) => ({
        label: s.label.trim(),
        value: s.value,
        color: s.color,
      }));

    const total = valid.reduce((sum, s) => sum + s.value, 0);
    if (total <= 0) {
      return { computedSlices: [] as ComputedSlice[], totalValue: 0 };
    }

    const major: Array<{ label: string; value: number; color?: string }> = [];
    let otherSum = 0;

    valid.forEach((item) => {
      const pct = (item.value / total) * 100;
      if (item.label.toLowerCase() === otherLabel.toLowerCase()) {
        otherSum += item.value;
      } else if (valid.length > 4 && pct < combineSmallBelowPct) {
        otherSum += item.value;
      } else {
        major.push(item);
      }
    });

    major.sort((a, b) => b.value - a.value);

    const ordered = [...major];
    if (otherSum > 0) {
      ordered.push({
        label: otherLabel,
        value: otherSum,
        color: OTHER_GREY,
      });
    }

    // Start from 0 deg (3 o'clock) clockwise for major slices so 'other' can sit gracefully at top if desired,
    // or arrange standard clockwise from 0 deg just like classic proportion charts
    let currentAngle = 0;
    const rawSlices: ComputedSlice[] = ordered.map((item, idx) => {
      const pct = (item.value / total) * 100;
      const sweep = (item.value / total) * 360;
      const startAngle = currentAngle;
      const endAngle = currentAngle + sweep;
      const midAngle = startAngle + sweep / 2;
      currentAngle = endAngle;

      const rad = (midAngle * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);

      const isTopOrBottom = Math.abs(cos) < 0.22;
      const isRight = cos >= 0;
      const textAnchor: 'start' | 'end' | 'middle' = isTopOrBottom
        ? 'middle'
        : isRight
        ? 'start'
        : 'end';

      const pos = polarToCartesian(cx, cy, labelRadius + (isTopOrBottom ? 4 : 2), midAngle);
      const isOther = item.label.toLowerCase() === otherLabel.toLowerCase();
      const color =
        item.color ||
        (isOther ? OTHER_GREY : MUTED_PASTEL_PALETTE[idx % MUTED_PASTEL_PALETTE.length]);

      return {
        label: item.label,
        value: item.value,
        pct,
        color,
        startAngle,
        endAngle,
        midAngle,
        isRight,
        anchorX: pos.x,
        anchorY: pos.y,
        line1Y: sin < 0 ? pos.y - 4 : pos.y + 1,
        line2Y: sin < 0 ? pos.y + 10 : pos.y + 15,
        textAnchor,
      };
    });

    // Gentle vertical anti-overlap pass on left & right label columns
    const minVerticalGap = 25;
    const separateColumn = (indices: number[]) => {
      indices.sort((a, b) => rawSlices[a].line1Y - rawSlices[b].line1Y);
      for (let i = 1; i < indices.length; i += 1) {
        const prev = rawSlices[indices[i - 1]];
        const curr = rawSlices[indices[i]];
        if (curr.line1Y - prev.line1Y < minVerticalGap) {
          const shift = minVerticalGap - (curr.line1Y - prev.line1Y);
          curr.line1Y += shift;
          curr.line2Y += shift;
        }
      }
      // Clamp within SVG bounds
      for (let i = indices.length - 1; i >= 0; i -= 1) {
        const curr = rawSlices[indices[i]];
        if (curr.line2Y > viewHeight - 8) {
          const pullUp = curr.line2Y - (viewHeight - 8);
          curr.line1Y -= pullUp;
          curr.line2Y -= pullUp;
        }
        if (i > 0) {
          const prev = rawSlices[indices[i - 1]];
          if (curr.line1Y - prev.line1Y < minVerticalGap) {
            const pullPrev = minVerticalGap - (curr.line1Y - prev.line1Y);
            prev.line1Y -= pullPrev;
            prev.line2Y -= pullPrev;
          }
        }
      }
    };

    const leftIndices = rawSlices
      .map((s, idx) => ({ s, idx }))
      .filter((x) => x.s.textAnchor === 'end')
      .map((x) => x.idx);
    const rightIndices = rawSlices
      .map((s, idx) => ({ s, idx }))
      .filter((x) => x.s.textAnchor === 'start')
      .map((x) => x.idx);

    if (leftIndices.length > 1) separateColumn(leftIndices);
    if (rightIndices.length > 1) separateColumn(rightIndices);

    return { computedSlices: rawSlices, totalValue: total };
  }, [slices, combineSmallBelowPct, otherLabel]);

  const hoveredSlice = hoveredIdx !== null ? computedSlices[hoveredIdx] || null : null;

  return (
    <div className={`relative flex flex-col items-center justify-center ${className}`}>
      <h4 className="mb-1 text-center font-display text-sm font-bold tracking-tight text-slate-900 dark:text-white">
        {title}
      </h4>

      {totalValue <= 0 || computedSlices.length === 0 ? (
        <div
          style={{ height: `${height}px` }}
          className="flex w-full flex-col items-center justify-center gap-2 text-center"
        >
          <svg viewBox="0 0 180 180" className="h-32 w-32 opacity-40" aria-hidden="true">
            <circle
              cx="90"
              cy="90"
              r="72"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeDasharray="6 6"
              className="text-slate-400 dark:text-slate-600"
            />
          </svg>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{emptyText}</p>
        </div>
      ) : (
        <div className="relative w-full" style={{ height: `${height}px` }}>
          <svg
            viewBox={`0 0 ${viewWidth} ${viewHeight}`}
            className="h-full w-full select-none"
            role="img"
            aria-label={title}
          >
            {/* Pie slices */}
            {computedSlices.map((slice, idx) => {
              const isFullCircle = computedSlices.length === 1 || slice.endAngle - slice.startAngle >= 359.95;
              const isHovered = hoveredIdx === idx;
              const isDimmed = hoveredIdx !== null && hoveredIdx !== idx;
              return isFullCircle ? (
                <circle
                  key={`${slice.label}-${idx}`}
                  cx={cx}
                  cy={cy}
                  r={isHovered ? radius + 3 : radius}
                  fill={slice.color}
                  className="stroke-white transition-all duration-150 dark:stroke-slate-950"
                  strokeWidth={1.5}
                  opacity={isDimmed ? 0.72 : 1}
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onMouseLeave={() => setHoveredIdx(null)}
                />
              ) : (
                <path
                  key={`${slice.label}-${idx}`}
                  d={describePieSlice(
                    cx,
                    cy,
                    isHovered ? radius + 4 : radius,
                    slice.startAngle,
                    slice.endAngle
                  )}
                  fill={slice.color}
                  className="stroke-white transition-all duration-150 dark:stroke-slate-950"
                  strokeWidth={1.35}
                  strokeLinejoin="round"
                  opacity={isDimmed ? 0.72 : 1}
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onMouseLeave={() => setHoveredIdx(null)}
                />
              );
            })}

            {/* Outside two-line radial labels */}
            {computedSlices.map((slice, idx) => {
              const displayLabel =
                slice.label.length > 18 ? `${slice.label.slice(0, 16)}…` : slice.label;
              const isHovered = hoveredIdx === idx;
              return (
                <g
                  key={`lbl-${slice.label}-${idx}`}
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onMouseLeave={() => setHoveredIdx(null)}
                  className="cursor-default"
                >
                  <text
                    x={slice.anchorX}
                    y={slice.line1Y}
                    textAnchor={slice.textAnchor}
                    fontSize={isHovered ? 12.5 : 11.5}
                    fontWeight={isHovered ? 700 : 500}
                    className="fill-slate-800 dark:fill-slate-200"
                  >
                    {displayLabel}
                  </text>
                  <text
                    x={slice.anchorX}
                    y={slice.line2Y}
                    textAnchor={slice.textAnchor}
                    fontSize={11}
                    fontWeight={500}
                    className="fill-slate-600 tabular-nums dark:fill-slate-400"
                  >
                    {slice.pct.toFixed(2)}%
                  </text>
                </g>
              );
            })}
          </svg>

          {hoveredSlice && (
            <div className="pointer-events-none absolute bottom-1 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-lg border border-slate-200 bg-white/95 px-2.5 py-1 text-[11px] font-semibold text-slate-800 shadow-sm backdrop-blur-xs dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-100">
              <span
                className="mr-1.5 inline-block h-2 w-2 rounded-full"
                style={{ backgroundColor: hoveredSlice.color }}
              />
              {hoveredSlice.label}: {hoveredSlice.pct.toFixed(2)}% ({hoveredSlice.value})
            </div>
          )}
        </div>
      )}
    </div>
  );
};
