import React, { useEffect, useRef, useState } from 'react';
import { motion, useMotionValue, useReducedMotion, useSpring, useTransform } from 'framer-motion';

/**
 * Global ambient cursor-following aurora halo that glides smoothly with spring physics.
 */
export const CursorGlow: React.FC = () => {
  const reduceMotion = useReducedMotion();
  const mouseX = useMotionValue(-600);
  const mouseY = useMotionValue(-600);
  const smoothX = useSpring(mouseX, { stiffness: 260, damping: 28, mass: 0.5 });
  const smoothY = useSpring(mouseY, { stiffness: 260, damping: 28, mass: 0.5 });

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      mouseX.set(e.clientX - 240);
      mouseY.set(e.clientY - 240);
    };
    if (reduceMotion) return;
    window.addEventListener('mousemove', onMove, { passive: true });
    return () => window.removeEventListener('mousemove', onMove);
  }, [mouseX, mouseY, reduceMotion]);

  // Respect the system "reduce motion" setting: no cursor-following glow.
  if (reduceMotion) return null;

  return (
    <motion.div
      aria-hidden="true"
      className="no-print pointer-events-none fixed top-0 left-0 z-10 w-[480px] h-[480px] rounded-full opacity-55 mix-blend-screen"
      style={{
        x: smoothX,
        y: smoothY,
        background:
          'radial-gradient(circle, rgba(99, 102, 241, 0.16) 0%, rgba(34, 211, 238, 0.10) 35%, rgba(217, 70, 239, 0.05) 55%, transparent 72%)',
        filter: 'blur(20px)',
      }}
    />
  );
};

/**
 * Interactive Glass Card with:
 * 1) Dual-layer mouse-tracking spotlight + glowing neon laser border
 * 2) Spring-damped 3D perspective tilt when `interactive` (or gentle lift on large panels)
 */
export const SpotlightCard: React.FC<{
  children: React.ReactNode;
  className?: string;
  interactive?: boolean;
  delay?: number;
  style?: React.CSSProperties;
  onClick?: () => void;
}> = ({ children, className = '', interactive = false, delay = 0, style, onClick }) => {
  const ref = useRef<HTMLDivElement>(null);
  const reduceMotion = useReducedMotion();
  const pctX = useMotionValue(0.5);
  const pctY = useMotionValue(0.5);

  const springX = useSpring(pctX, { stiffness: 300, damping: 24 });
  const springY = useSpring(pctY, { stiffness: 300, damping: 24 });

  const maxDeg = reduceMotion ? 0 : interactive ? 6.5 : 1.4;
  const rotateX = useTransform(springY, [0, 1], [maxDeg, -maxDeg]);
  const rotateY = useTransform(springX, [0, 1], [-maxDeg, maxDeg]);

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!ref.current) return;
    const rect = ref.current.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    ref.current.style.setProperty('--mouse-x', `${x}px`);
    ref.current.style.setProperty('--mouse-y', `${y}px`);
    pctX.set(Math.max(0, Math.min(1, x / (rect.width || 1))));
    pctY.set(Math.max(0, Math.min(1, y / (rect.height || 1))));
  };

  const handleMouseLeave = () => {
    pctX.set(0.5);
    pctY.set(0.5);
  };

  return (
    <motion.div
      ref={ref}
      onClick={onClick}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      whileHover={
        reduceMotion
          ? undefined
          : interactive
          ? { y: -5, scale: 1.018, transition: { type: 'spring', stiffness: 380, damping: 22 } }
          : { y: -2, transition: { duration: 0.22 } }
      }
      whileTap={onClick ? { scale: 0.985 } : undefined}
      transition={{ duration: 0.38, delay, ease: [0.22, 1, 0.36, 1] }}
      className={`glass-card spotlight-surface rounded-2xl ${onClick ? 'cursor-pointer' : ''} ${className}`}
      style={{
        transformPerspective: 1000,
        rotateX,
        rotateY,
        ...style,
      }}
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
 * Animated SVG Radial Gauge with hover spring pop & neon halo glow.
 */
export const RadialGauge: React.FC<{
  value: number;
  max: number;
  label: string;
  displayText: string;
  size?: number;
  gradientId?: string;
}> = ({ value, max, label, displayText, size = 70, gradientId = 'gaugeGrad' }) => {
  const stroke = 6.5;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const ratio = Math.max(0, Math.min(1, value / max));
  const offset = circumference * (1 - ratio);

  return (
    <motion.div
      whileHover={{ scale: 1.09, y: -2 }}
      transition={{ type: 'spring', stiffness: 400, damping: 20 }}
      className="group inline-flex items-center gap-2.5 rounded-2xl border border-transparent hover:border-[var(--line-strong)] px-2.5 py-1.5 transition-colors cursor-default"
    >
      <div
        className="relative transition-all duration-300 group-hover:drop-shadow-[0_0_14px_rgba(139,92,246,0.75)]"
        style={{ width: size, height: size }}
      >
        <svg width={size} height={size} className="-rotate-90">
          <defs>
            <linearGradient id={gradientId} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#6366f1" />
              <stop offset="50%" stopColor="#a855f7" />
              <stop offset="100%" stopColor="#22d3ee" />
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
        <div className="absolute inset-0 flex items-center justify-center font-num text-xs font-extrabold group-hover:scale-110 transition-transform">
          {displayText}
        </div>
      </div>
      <div className="text-xs leading-tight">
        <div className="font-bold group-hover:text-cyan-400 transition-colors">{label}</div>
        <div className="text-[11px]" style={{ color: 'var(--muted)' }}>
          Priority Index
        </div>
      </div>
    </motion.div>
  );
};

/**
 * Interactive Conversion Chasm Visual Bar with hover focus, neon glow & delta pill.
 */
export const ConversionGapVisual: React.FC<{
  targetLabel: string;
  targetRate: number;
  cmpLabel: string;
  cmpRate: number;
  sameCountryRate?: number | null;
  zh?: boolean;
}> = ({ targetLabel, targetRate, cmpLabel, cmpRate, sameCountryRate, zh }) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const maxVal = Math.max(targetRate, cmpRate, sameCountryRate || 0, 0.05) * 1.18;

  const items = [
    {
      label: targetLabel,
      rate: targetRate,
      gradient: 'linear-gradient(90deg, #f43f5e 0%, #fb7185 100%)',
      glow: '0 0 16px rgba(244, 63, 94, 0.65)',
      badge: zh ? '当前目标组' : 'Target Segment',
    },
    {
      label: cmpLabel,
      rate: cmpRate,
      gradient: 'linear-gradient(90deg, #4f46e5 0%, #22d3ee 100%)',
      glow: '0 0 16px rgba(34, 211, 238, 0.65)',
      badge: zh ? '对比基准组' : 'Benchmark',
    },
  ];

  if (sameCountryRate != null && sameCountryRate > 0) {
    items.push({
      label: zh ? `${cmpLabel} (同客源国标准化)` : `${cmpLabel} (Same-Country Mix)`,
      rate: sameCountryRate,
      gradient: 'linear-gradient(90deg, #10b981 0%, #34d399 100%)',
      glow: '0 0 16px rgba(16, 185, 129, 0.65)',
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
        const isHov = hoveredIdx === idx;
        const isDimmed = hoveredIdx !== null && hoveredIdx !== idx;
        return (
          <motion.div
            key={idx}
            onMouseEnter={() => setHoveredIdx(idx)}
            onMouseLeave={() => setHoveredIdx(null)}
            animate={{
              x: isHov ? 4 : 0,
              opacity: isDimmed ? 0.55 : 1,
            }}
            transition={{ duration: 0.2 }}
            className="space-y-1 rounded-lg p-1.5 -mx-1.5 hover:bg-white/5 cursor-pointer"
          >
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold truncate pr-2">
                {it.label}{' '}
                <span className="text-[10px] opacity-75">· {it.badge}</span>
              </span>
              <span className="font-num font-extrabold text-sm">{(it.rate * 100).toFixed(1)}%</span>
            </div>
            <div className="h-3 w-full rounded-full overflow-hidden" style={{ backgroundColor: 'var(--paper)' }}>
              <motion.div
                className="h-full rounded-full transition-shadow duration-300"
                style={{
                  background: it.gradient,
                  boxShadow: isHov ? it.glow : 'none',
                }}
                initial={{ width: 0 }}
                animate={{ width: `${pctW.toFixed(1)}%` }}
                transition={{ duration: 0.75, delay: 0.08 * idx, ease: [0.22, 1, 0.36, 1] }}
              />
            </div>
          </motion.div>
        );
      })}
    </div>
  );
};
