import React from 'react';

/** Page title block in the app's style: small eyebrow, large title, one-line explanation, actions on the right. */
export const PageHeader: React.FC<{
  eyebrow?: string;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
  children?: React.ReactNode;
}> = ({ eyebrow, title, subtitle, actions, children }) => (
  <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-1">
    <div className="min-w-0 flex-1 space-y-1.5">
      {eyebrow && <div className="eyebrow">{eyebrow}</div>}
      <h1 className="font-display text-[30px] sm:text-[36px] font-bold leading-[1.1] tracking-[-0.035em]">{title}</h1>
      {subtitle && (
        <p className="text-[15px] leading-relaxed max-w-4xl" style={{ color: 'var(--muted)' }}>
          {subtitle}
        </p>
      )}
      {children}
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
  </div>
);

/** A metric tile: icon + label, big value, one line of context, optional status pill. */
export const StatCard: React.FC<{
  icon?: React.ReactNode;
  label: string;
  value: React.ReactNode;
  sub?: React.ReactNode;
  pill?: { text: string; tone: 'good' | 'warn' | 'bad' | 'info' };
}> = ({ icon, label, value, sub, pill }) => (
  <div className="glass-card spotlight-surface p-5 flex flex-col gap-1.5">
    <div className="flex items-center gap-2 text-[12.5px] font-semibold" style={{ color: 'var(--muted)' }}>
      {icon && <span style={{ color: 'var(--accent)' }}>{icon}</span>}
      {label}
    </div>
    <div className="font-display text-[30px] font-bold leading-none tracking-[-0.03em] font-num">{value}</div>
    <div className="flex items-end justify-between gap-2 mt-auto pt-1">
      {sub && (
        <div className="text-[12px] leading-snug" style={{ color: 'var(--muted)' }}>
          {sub}
        </div>
      )}
      {pill && (
        <span className="pill shrink-0" style={{ backgroundColor: `var(--${pill.tone}-soft)`, color: `var(--${pill.tone})` }}>
          {pill.text}
        </span>
      )}
    </div>
  </div>
);
