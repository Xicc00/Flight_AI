import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowUpRight, Filter } from 'lucide-react';
import { apiFetch } from '../api/client';
import { SpotlightCard } from '../components/MotionPrimitives';
import { useApp } from '../context/AppContext';
import { DIM_LABEL_ZH } from '../i18n/translations';
import { fmtCurrency, fmtInt, fmtPct, fmtPts } from '../utils/format';

export const SegmentExplorerPage: React.FC<{
  onPickPatternForBrief: (patternKey: string) => void;
}> = ({ onPickPatternForBrief }) => {
  const { dataVersion, lang, showToast } = useApp();
  const [dim, setDim] = useState<string>('channel');
  const [dimOptions, setDimOptions] = useState<Array<{ key: string; label: string }>>([]);
  const [comp, setComp] = useState<any>(null);

  const [customChannel, setCustomChannel] = useState<string>('Mobile');
  const [customBag, setCustomBag] = useState<string>('Added');
  const [customTrip, setCustomTrip] = useState<string>('');
  const [customDur, setCustomDur] = useState<string>('');
  const [customResult, setCustomResult] = useState<any>(null);

  const zh = lang === 'zh';

  useEffect(() => {
    apiFetch('/api/analytics/dimensions').then(setDimOptions).catch(() => {});
  }, []);

  useEffect(() => {
    apiFetch(`/api/analytics/compare-dimension?dimension=${encodeURIComponent(dim)}`)
      .then(setComp)
      .catch((e) => showToast(e.message || 'Comparison unavailable'));
  }, [dim, dataVersion, showToast]);

  const runCustomQuery = async () => {
    const filters: Record<string, string> = {};
    if (customChannel) filters.channel = customChannel;
    if (customBag) filters.bag = customBag;
    if (customTrip) filters.trip = customTrip;
    if (customDur) filters.dur = customDur;
    try {
      const res = await apiFetch('/api/analytics/custom-segment', {
        method: 'POST',
        body: JSON.stringify(filters),
      });
      setCustomResult(res);
    } catch (e: any) {
      showToast(e.message || 'Custom slice failed');
    }
  };

  useEffect(() => {
    runCustomQuery();
  }, [dataVersion]);

  const flagBadge = (flag: string) => {
    if (flag === 'clear')
      return (
        <span className="inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-bold" style={{ backgroundColor: 'var(--good-soft)', color: 'var(--good)' }}>
          {zh ? '显著差距' : 'Clear gap'}
        </span>
      );
    if (flag === 'possible')
      return (
        <span className="inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-bold" style={{ backgroundColor: 'var(--warn-soft)', color: 'var(--warn)' }}>
          {zh ? '潜在差距' : 'Possible gap'}
        </span>
      );
    if (flag === 'small')
      return (
        <span className="inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-bold" style={{ backgroundColor: 'var(--surface-2)', color: 'var(--muted)' }}>
          {zh ? '样本过小' : 'Too small'}
        </span>
      );
    return (
      <span className="inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-bold" style={{ backgroundColor: 'var(--surface-2)', color: 'var(--muted)' }}>
        {zh ? '无显著差异' : 'No clear gap'}
      </span>
    );
  };

  const rows: any[] = comp?.rows || [];
  const maxScale = Math.min(
    1,
    Math.max(
      0.05,
      comp?.overall_rate || 0.15,
      ...rows.map((s) => Math.max(s.ci?.[1] || 0, s.cmp?.rate || 0))
    ) * 1.14
  );

  return (
    <div className="space-y-6">
      <SpotlightCard className="p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="text-xs font-bold uppercase tracking-wider text-gradient-brand">
              {zh ? '步骤 2 · 全维度客群与同类条件漏斗对比' : 'Step 2 · Stratified Segment & Funnel Comparison'}
            </span>
            <h2 className="font-display text-xl font-extrabold mt-0.5">
              {zh ? '识别低完单率客群与营收流失敞口' : 'Identify High-Impact Conversion Drop-Offs'}
            </h2>
          </div>

          <label className="flex items-center gap-2.5 text-xs font-bold">
            <span style={{ color: 'var(--muted)' }}>{zh ? '对比维度：' : 'Compare by:'}</span>
            <select
              value={dim}
              onChange={(e) => setDim(e.target.value)}
              className="rounded-xl border px-3.5 py-2 text-xs sm:text-sm font-semibold cursor-pointer"
              style={{ borderColor: 'var(--line-strong)', backgroundColor: 'var(--surface-solid)', color: 'var(--ink)' }}
            >
              {dimOptions.map((o) => (
                <option key={o.key} value={o.key}>
                  {zh ? DIM_LABEL_ZH[o.key] || o.label : o.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        {comp && (
          <p className="text-xs leading-relaxed" style={{ color: 'var(--muted)' }}>
            {dim.startsWith('mobile×')
              ? zh
                ? '同条件公平对比：每个移动端客群仅与做出完全相同附加服务选择的网页端旅客对比，排除附加服务偏好混杂。'
                : 'Like-for-like comparison: each mobile group is compared strictly with web (Internet) travelers who made the exact same choice. '
              : zh
              ? '每个客群与其余全部预订尝试进行双比例 Z 检验。'
              : 'Each group is compared against all other attempts via two-proportion z-test. '}
            {zh
              ? `玫红竖线代表对照组转化率；整体均值 ${fmtPct(comp.overall_rate)}；采用 p < 0.01 作为显著阈值。`
              : `Rose marker: comparison group rate. Overall conversion ${fmtPct(comp.overall_rate)}. Strict p < 0.01 threshold.`}
            {(dim === 'route' || dim === 'market') &&
              (zh
                ? `（展示流量最大的前 30 个，共 ${fmtInt(comp.total_distinct)} 个）`
                : ` Showing 30 largest of ${fmtInt(comp.total_distinct)}.`)}
          </p>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-xs sm:text-sm">
            <thead>
              <tr className="border-b text-xs uppercase" style={{ borderColor: 'var(--line)', color: 'var(--muted)' }}>
                <th className="py-2.5 text-left">{zh ? '客群分组' : 'Segment Group'}</th>
                <th className="py-2.5 text-right">{zh ? '尝试数' : 'Attempts'}</th>
                <th className="py-2.5 text-right">{zh ? '出票数' : 'Bookings'}</th>
                <th className="py-2.5 text-left min-w-[180px]">{zh ? '完单率 (95%区间 & 对照红线)' : 'Rate (95% CI & Benchmark)'}</th>
                <th className="py-2.5 text-right">{zh ? '转化率' : 'Rate'}</th>
                <th className="py-2.5 text-right">{zh ? '对比差值' : 'vs. Comp'}</th>
                <th className="py-2.5 text-right">p</th>
                <th className="py-2.5 text-right">{zh ? '月度潜在 GBV' : 'Monthly GBV'}</th>
                <th className="py-2.5 text-left">{zh ? '统计证据' : 'Evidence'}</th>
                <th className="py-2.5 text-right"></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((s: any, idx: number) => {
                const isSmall = s.flag === 'small';
                const barW = Math.min(100, (100 * s.rate) / maxScale);
                const ciLeft = Math.min(100, (100 * (s.ci?.[0] || 0)) / maxScale);
                const ciWidth = Math.min(100 - ciLeft, (100 * ((s.ci?.[1] || 0) - (s.ci?.[0] || 0))) / maxScale);
                const cmpLeft = Math.min(100, (100 * (s.cmp?.rate || 0)) / maxScale);

                return (
                  <tr
                    key={s.key}
                    className="border-b last:border-0 hover:bg-indigo-500/5 transition"
                    style={{ borderColor: 'var(--line)', opacity: isSmall ? 0.5 : 1 }}
                  >
                    <td className="py-3 font-semibold whitespace-nowrap">
                      {dim.startsWith('mobile×') ? s.label : (Object.values(s.filters)[0] as string)}
                    </td>
                    <td className="py-3 text-right font-num">{fmtInt(s.n)}</td>
                    <td className="py-3 text-right font-num">{fmtInt(s.b)}</td>
                    <td className="py-3">
                      <div className="relative h-3.5 rounded-full overflow-visible" style={{ backgroundColor: 'var(--paper)' }}>
                        <motion.div
                          className="absolute inset-y-0 left-0 rounded-full"
                          style={{
                            background:
                              s.diff < 0
                                ? 'linear-gradient(90deg, #6366f1 0%, #06b6d4 100%)'
                                : 'linear-gradient(90deg, #10b981 0%, #34d399 100%)',
                          }}
                          initial={{ width: 0 }}
                          animate={{ width: `${barW.toFixed(1)}%` }}
                          transition={{ duration: 0.55, delay: Math.min(0.3, idx * 0.015) }}
                        />
                        <div
                          className="absolute top-1 h-1.5 rounded-full opacity-55"
                          style={{ left: `${ciLeft.toFixed(1)}%`, width: `${ciWidth.toFixed(1)}%`, backgroundColor: 'var(--ink)' }}
                        />
                        <div
                          className="absolute -top-1 -bottom-1 w-0.5 rounded-full"
                          title={`Comparison: ${fmtPct(s.cmp?.rate)}`}
                          style={{ left: `${cmpLeft.toFixed(1)}%`, backgroundColor: '#f43f5e', boxShadow: '0 0 8px #f43f5e' }}
                        />
                      </div>
                    </td>
                    <td className="py-3 text-right font-num font-bold">{s.n ? fmtPct(s.rate) : '—'}</td>
                    <td className="py-3 text-right font-num font-semibold whitespace-nowrap" style={{ color: s.diff < 0 ? 'var(--bad)' : 'var(--good)' }}>
                      {s.n ? fmtPts(s.diff) : '—'}
                    </td>
                    <td className="py-3 text-right font-num">
                      {isSmall ? '—' : s.p < 0.001 ? '<0.001' : s.p.toFixed(3)}
                    </td>
                    <td className="py-3 text-right font-num text-amber-400">
                      {s.monthly_gbv_at_stake > 0 ? fmtCurrency(s.monthly_gbv_at_stake, comp.currency) : '—'}
                    </td>
                    <td className="py-3">{flagBadge(s.flag)}</td>
                    <td className="py-3 text-right">
                      {s.flag === 'clear' && s.diff < 0 && (
                        <button
                          type="button"
                          onClick={() => onPickPatternForBrief(s.key)}
                          className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold cursor-pointer hover:border-[var(--accent)] whitespace-nowrap"
                          style={{ borderColor: 'var(--line)', backgroundColor: 'var(--surface-2)' }}
                        >
                          {zh ? '生成简报' : 'Brief'} <ArrowUpRight className="w-3 h-3 text-indigo-400" />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </SpotlightCard>

      <SpotlightCard delay={0.12} className="p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Filter className="w-5 h-5 text-indigo-400" />
          <h3 className="font-display text-lg font-extrabold">
            {zh ? '自定义多维交叉漏斗切片器 (Ad-hoc Multi-Filter Lab)' : 'Custom Multi-Filter Cohort Inspector'}
          </h3>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 items-end">
          <label className="text-xs flex flex-col gap-1.5">
            <span className="font-semibold" style={{ color: 'var(--muted)' }}>Sales Channel</span>
            <select
              value={customChannel}
              onChange={(e) => setCustomChannel(e.target.value)}
              className="rounded-xl border px-3 py-2 text-xs"
              style={{ borderColor: 'var(--line)', backgroundColor: 'var(--surface-solid)' }}
            >
              <option value="">Any</option>
              <option value="Mobile">Mobile</option>
              <option value="Internet">Internet</option>
            </select>
          </label>

          <label className="text-xs flex flex-col gap-1.5">
            <span className="font-semibold" style={{ color: 'var(--muted)' }}>Extra Baggage</span>
            <select
              value={customBag}
              onChange={(e) => setCustomBag(e.target.value)}
              className="rounded-xl border px-3 py-2 text-xs"
              style={{ borderColor: 'var(--line)', backgroundColor: 'var(--surface-solid)' }}
            >
              <option value="">Any</option>
              <option value="Added">Added</option>
              <option value="Not added">Not added</option>
            </select>
          </label>

          <label className="text-xs flex flex-col gap-1.5">
            <span className="font-semibold" style={{ color: 'var(--muted)' }}>Trip Type</span>
            <select
              value={customTrip}
              onChange={(e) => setCustomTrip(e.target.value)}
              className="rounded-xl border px-3 py-2 text-xs"
              style={{ borderColor: 'var(--line)', backgroundColor: 'var(--surface-solid)' }}
            >
              <option value="">Any</option>
              <option value="RoundTrip">RoundTrip</option>
              <option value="OneWay">OneWay</option>
              <option value="CircleTrip">CircleTrip</option>
            </select>
          </label>

          <label className="text-xs flex flex-col gap-1.5">
            <span className="font-semibold" style={{ color: 'var(--muted)' }}>Flight Duration</span>
            <select
              value={customDur}
              onChange={(e) => setCustomDur(e.target.value)}
              className="rounded-xl border px-3 py-2 text-xs"
              style={{ borderColor: 'var(--line)', backgroundColor: 'var(--surface-solid)' }}
            >
              <option value="">Any</option>
              <option value="Up to 6 h">Up to 6 h</option>
              <option value="6–8 h">6–8 h</option>
              <option value="Over 8 h">Over 8 h</option>
            </select>
          </label>

          <button
            type="button"
            onClick={runCustomQuery}
            className="btn-aurora rounded-xl py-2.5 px-4 text-xs font-bold cursor-pointer"
          >
            {zh ? '计算交叉切片' : 'Inspect Slice'}
          </button>
        </div>

        {customResult?.segment && (
          <div className="rounded-2xl border p-4 grid grid-cols-1 sm:grid-cols-4 gap-4 text-xs" style={{ borderColor: 'var(--line-strong)', backgroundColor: 'var(--surface-2)' }}>
            <div>
              <div style={{ color: 'var(--muted)' }}>{zh ? '交叉条件客群' : 'Cohort'}</div>
              <div className="font-display font-bold text-sm mt-0.5">{customResult.segment.label}</div>
            </div>
            <div>
              <div style={{ color: 'var(--muted)' }}>{zh ? '样本量 · 转化率' : 'Attempts · Rate'}</div>
              <div className="font-num font-bold text-sm mt-0.5 text-cyan-400">
                {fmtInt(customResult.segment.n)} · {fmtPct(customResult.segment.rate)}
              </div>
            </div>
            <div>
              <div style={{ color: 'var(--muted)' }}>{zh ? `对比组 (${customResult.segment.cmp.label})` : `vs. ${customResult.segment.cmp.label}`}</div>
              <div className="font-num font-bold text-sm mt-0.5">
                {fmtPct(customResult.segment.cmp.rate)} ({fmtPts(customResult.segment.diff)})
              </div>
            </div>
            <div className="flex items-center justify-between">
              <div>
                <div style={{ color: 'var(--muted)' }}>{zh ? '证据等级' : 'Evidence'}</div>
                <div className="mt-1">{flagBadge(customResult.segment.flag)}</div>
              </div>
              {customResult.segment.n >= 50 && (
                <button
                  type="button"
                  onClick={() => onPickPatternForBrief(customResult.segment.key)}
                  className="btn-aurora rounded-xl px-3 py-1.5 text-xs font-bold cursor-pointer"
                >
                  {zh ? '以此拟定实验' : 'Use in Brief'}
                </button>
              )}
            </div>
          </div>
        )}
      </SpotlightCard>
    </div>
  );
};
