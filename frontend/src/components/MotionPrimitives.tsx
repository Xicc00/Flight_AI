import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';

/**
 * Interactive Glass Card with mouse-tracking radial spotlight + entrance motion.
 */
export const SpotlightCard: React.FC<{
  children: React.ReactNode;
  className?: string;
  interactive?: boolean;
  delay?: number;
  style?: React.CSSProperties;
}> = ({ children, className = '', interactive = false, delay = 0, style }) => {
  const ref = useRef<HTMLDivElement>(null);

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!ref.current) return;
    const rect = ref.current.getBoundingClientRect();
    ref.current.style.setProperty('--mouse-x', `${e.clientX - rect.left}px`);
    ref.current.style.setProperty('--mouse-y', `${e.clientY - rect.top}px`);
  };

  return (
    <motion.div
      ref={ref}
      onMouseMove={handleMouseMove}
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.38, delay, ease: [0.22, 1, 0.36, 1] }}
      className={`glass-card spotlight-surface rounded-2xl ${interactive ? 'glass-card-interactive' : ''} ${className}`}
      style={style}
    >
      {children}
    </motion.div>
  );
};

/**
 * Smooth animated counter for KPI metrics.
 */
export const AnimatedCounter: React.FC<{
  value: number;
  formatter?: (v: number) => string;
  durationMs?: number;
}> = ({ value, formatter = (v) => Math.round(v).toLocaleString('en-US'), durationMs = 650 }) => {
  const [display, setDisplay] = useState<number>(value);
  const prevRef = useRef<number>(0);

  useEffect(() => {
    const startVal = prevRef.current;
    const delta = value - startVal;
    if (Math.abs(delta) < 1e-9) {
      setDisplay(value);
      return;
    }
    let rafId = 0;
    const t0 = performance.now();
    const tick = (now: number) => {
      const elapsed = now - t0;
      const p = Math.min(1, elapsed / durationMs);
      // Cubic ease-out
      const eased = 1 - Math.pow(1 - p, 3);
      setDisplay(startVal + delta * eased);
      if (p < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        prevRef.current = value;
      }
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [value, durationMs]);

  return <>{formatter(display)}</>;
};

/**
 * Animated SVG Radial Gauge for ICE Score / ROC-AUC.
 */
export const RadialGauge: React.FC<{
  value: number;
  max: number;
  label: string;
  displayText: string;
  size?: number;
  gradientId?: string;
}> = ({ value, max, label, displayText, size = 68, gradientId = 'gaugeGrad' }) => {
  const stroke = 6;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const ratio = Math.max(0, Math.min(1, value / max));
  const offset = circumference * (1 - ratio);

  return (
    <div className="inline-flex items-center gap-2.5">
      <div className="relative" style={{ width: size, height: size }}>
        <svg width={size} height={size} className="-rotate-90">
          <defs>
            <linearGradient id={gradientId} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#6366f1" />
              <stop offset="50%" stopColor="#a855f7" />
              <stop offset="100%" stopColor="#06b6d4" />
            </linearGradient>
          </defs>
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="transparent"
            stroke="var(--line)"
            strokeWidth={stroke}
          />
          <motion.circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="transparent"
            stroke={`url(#${gradientId})`}
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={circumference}
            initial={{ strokeDashoffset: circumference }}
            animate={{ strokeDashoffset: offset }}
            transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
          />
        </svg>
        <div className="absolute inset-0 flex items-center justify-center font-num text-xs font-bold">
          {displayText}
        </div>
      </div>
      <div className="text-xs leading-tight">
        <div className="font-semibold">{label}</div>
        <div className="text-[11px]" style={{ color: 'var(--muted)' }}>
          Priority Index
        </div>
      </div>
    </div>
  );
};

/**
 * Animated Conversion Chasm Visual Bar comparing Target Group, Benchmark, and Country-Reweighted Rate.
 */
export const ConversionGapVisual: React.FC<{
  targetLabel: string;
  targetRate: number;
  cmpLabel: string;
  cmpRate: number;
  sameCountryRate?: number | null;
  zh?: boolean;
}> = ({ targetLabel, targetRate, cmpLabel, cmpRate, sameCountryRate, zh }) => {
  const maxVal = Math.max(targetRate, cmpRate, sameCountryRate || 0, 0.05) * 1.18;

  const items = [
    {
      label: targetLabel,
      rate: targetRate,
      gradient: 'linear-gradient(90deg, #f43f5e 0%, #fb7185 100%)',
      badge: zh ? '当前目标组' : 'Target Segment',
    },
    {
      label: cmpLabel,
      rate: cmpRate,
      gradient: 'linear-gradient(90deg, #4f46e5 0%, #06b6d4 100%)',
      badge: zh ? '对比基准组' : 'Benchmark',
    },
  ];

  if (sameCountryRate != null && sameCountryRate > 0) {
    items.push({
      label: zh ? `${cmpLabel} (同客源国标准化)` : `${cmpLabel} (Same-Country Mix)`,
      rate: sameCountryRate,
      gradient: 'linear-gradient(90deg, #10b981 0%, #34d399 100%)',
      badge: zh ? '排除国家混杂后' : 'De-confounded',
    });
  }

  return (
    <div
      className="rounded-xl border p-3.5 space-y-2.5"
      style={{ borderColor: 'var(--line)', backgroundColor: 'var(--surface-2)' }}
    >
      {items.map((it, idx) => {
        const pctW = Math.min(100, (100 * it.rate) / maxVal);
        return (
          <div key={idx} className="space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium truncate pr-2">
                {it.label}{' '}
                <span className="text-[10px] opacity-75">· {it.badge}</span>
              </span>
              <span className="font-num font-bold">{(it.rate * 100).toFixed(1)}%</span>
            </div>
            <div className="h-2.5 w-full rounded-full overflow-hidden" style={{ backgroundColor: 'var(--paper)' }}>
              <motion.div
                className="h-full rounded-full"
                style={{ background: it.gradient }}
                initial={{ width: 0 }}
                animate={{ width: `${pctW.toFixed(1)}%` }}
                transition={{ duration: 0.75, delay: 0.08 * idx, ease: [0.22, 1, 0.36, 1] }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
};
