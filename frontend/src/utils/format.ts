export function fmtInt(n: number | null | undefined): string {
  if (n == null || Number.isNaN(Number(n))) return '0';
  return Math.round(Number(n)).toLocaleString('en-US');
}

export function fmtPct(x: number | null | undefined, decimals = 1): string {
  if (x == null || Number.isNaN(Number(x))) return '0.0%';
  return `${(100 * Number(x)).toFixed(decimals)}%`;
}

export function fmtPts(x: number | null | undefined): string {
  if (x == null || Number.isNaN(Number(x))) return '0.0 pts';
  const v = 100 * Number(x);
  return `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(1)} pts`;
}

export function fmtPval(p: number | null | undefined): string {
  if (p == null || Number.isNaN(Number(p))) return 'p = 1.000';
  return p < 0.001 ? 'p < 0.001' : `p = ${Number(p).toFixed(3)}`;
}

export function fmtCurrency(amount: number | null | undefined, currency = 'USD'): string {
  if (amount == null || Number.isNaN(Number(amount))) return `${currency} 0`;
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency,
      maximumFractionDigits: 0,
    }).format(Number(amount));
  } catch {
    return `${currency} ${fmtInt(amount)}`;
  }
}
