import React from 'react';

// Small dependency-free SVG charts used by the prediction pages. Colours come from theme variables.

type Pt = { x: number; y: number };

export const LineChart: React.FC<{
  series: Array<{ points: Pt[]; color: string; label: string; dashed?: boolean }>;
  xMax?: number;
  yMax?: number;
  xFormat?: (v: number) => string;
  yFormat?: (v: number) => string;
  height?: number;
  width?: number;
  marker?: { x: number; label: string };
  ariaLabel: string;
}> = ({ series, xMax, yMax, xFormat = (v) => String(v), yFormat = (v) => String(v), height = 200, width = 600, marker, ariaLabel }) => {
  const W = width;
  const H = height;
  const pad = { l: 56, r: 14, t: 12, b: 30 };
  const allX = series.flatMap((s) => s.points.map((p) => p.x));
  const allY = series.flatMap((s) => s.points.map((p) => p.y));
  const xm = xMax ?? Math.max(1, ...allX);
  const ym = yMax ?? Math.max(1e-9, ...allY) * 1.08;
  const sx = (x: number) => pad.l + (x / xm) * (W - pad.l - pad.r);
  const sy = (y: number) => H - pad.b - (y / ym) * (H - pad.t - pad.b);
  const ticks = [0, 0.25, 0.5, 0.75, 1];
  return (
    <figure className="space-y-1.5">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label={ariaLabel}>
        {ticks.map((t) => (
          <g key={`y${t}`}>
            <line x1={pad.l} x2={W - pad.r} y1={sy(t * ym)} y2={sy(t * ym)} stroke="var(--line)" strokeWidth={0.6} />
            <text x={pad.l - 6} y={sy(t * ym)} textAnchor="end" dominantBaseline="central" fontSize={10.5} fill="var(--muted)">
              {yFormat(t * ym)}
            </text>
          </g>
        ))}
        {ticks.map((t) => (
          <text key={`x${t}`} x={sx(t * xm)} y={H - pad.b + 16} textAnchor="middle" fontSize={10.5} fill="var(--muted)">
            {xFormat(t * xm)}
          </text>
        ))}
        {marker && (
          <g>
            <line x1={sx(marker.x)} x2={sx(marker.x)} y1={pad.t} y2={H - pad.b} stroke="var(--ink)" strokeDasharray="3 3" strokeWidth={0.8} />
            <text x={Math.min(sx(marker.x) + 4, W - 120)} y={pad.t + 10} fontSize={10.5} fill="var(--ink)">
              {marker.label}
            </text>
          </g>
        )}
        {series.map((s) => (
          <polyline
            key={s.label}
            fill="none"
            stroke={s.color}
            strokeWidth={2}
            strokeDasharray={s.dashed ? '4 4' : undefined}
            points={s.points.map((p) => `${sx(p.x)},${sy(p.y)}`).join(' ')}
          />
        ))}
      </svg>
      <figcaption className="flex flex-wrap gap-3 text-[11px]" style={{ color: 'var(--muted)' }}>
        {series.map((s) => (
          <span key={s.label} className="flex items-center gap-1.5">
            <i className="inline-block w-3.5 h-0.5" style={{ backgroundColor: s.color, opacity: s.dashed ? 0.6 : 1 }} />
            {s.label}
          </span>
        ))}
      </figcaption>
    </figure>
  );
};

export const Histogram: React.FC<{ counts: number[]; color?: string; ariaLabel: string; xFormat?: (i: number, n: number) => string }> = ({
  counts,
  color = 'var(--accent)',
  ariaLabel,
  xFormat = (i, n) => `${Math.round((i / n) * 100)}%`,
}) => {
  const max = Math.max(1, ...counts);
  return (
    <div role="img" aria-label={ariaLabel} className="space-y-1">
      <div className="flex items-end gap-[3px] h-24">
        {counts.map((c, i) => (
          <div key={i} className="flex-1 rounded-t-sm" style={{ height: `${(c / max) * 100}%`, minHeight: c ? 2 : 0, backgroundColor: color, opacity: 0.85 }} title={`${xFormat(i, counts.length)}–${xFormat(i + 1, counts.length)}: ${c}`} />
        ))}
      </div>
      <div className="flex justify-between text-[10.5px] font-num" style={{ color: 'var(--muted)' }}>
        <span>0%</span>
        <span>50%</span>
        <span>100%</span>
      </div>
    </div>
  );
};

/** Horizontal bars around zero: positive to the right (good colour), negative to the left. */
export const DivergingBars: React.FC<{
  items: Array<{ key: string; label: string; value: number; sub?: string }>;
  format: (v: number) => string;
  maxAbs?: number;
}> = ({ items, format, maxAbs }) => {
  const m = maxAbs ?? Math.max(1e-9, ...items.map((i) => Math.abs(i.value)));
  return (
    <ul className="space-y-1.5">
      {items.map((it) => {
        const w = Math.min(50, (Math.abs(it.value) / m) * 50);
        const pos = it.value >= 0;
        return (
          <li key={it.key} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_3.5rem] items-center gap-2 text-xs">
            <span className="truncate" title={it.label}>
              {it.label}
              {it.sub && <span style={{ color: 'var(--muted)' }}> · {it.sub}</span>}
            </span>
            <span className="relative h-3.5 rounded-sm" style={{ backgroundColor: 'var(--surface-2)' }}>
              <span className="absolute top-0 bottom-0 w-px" style={{ left: '50%', backgroundColor: 'var(--line-strong)' }} />
              <span
                className="absolute top-0.5 bottom-0.5 rounded-sm"
                style={{
                  left: pos ? '50%' : `${50 - w}%`,
                  width: `${w}%`,
                  backgroundColor: pos ? 'var(--good)' : 'var(--bad)',
                }}
              />
            </span>
            <span className="text-right font-num font-semibold" style={{ color: pos ? 'var(--good)' : 'var(--bad)' }}>
              {format(it.value)}
            </span>
          </li>
        );
      })}
    </ul>
  );
};

export const ChanceBar: React.FC<{ value: number; color?: string }> = ({ value, color = 'var(--accent)' }) => (
  <span className="flex items-center gap-2 min-w-[7rem]">
    <span className="relative h-2 flex-1 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--surface-2)' }}>
      <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${Math.round(value * 100)}%`, backgroundColor: color }} />
    </span>
    <span className="font-num text-xs font-semibold w-10 text-right">{(value * 100).toFixed(0)}%</span>
  </span>
);
