import React, { useEffect, useState } from 'react';
import { ArrowLeftRight, CheckCircle2, Database, RefreshCw, Upload } from 'lucide-react';
import { apiFetch } from '../api/client';
import { SpotlightCard } from '../components/MotionPrimitives';
import { useApp } from '../context/AppContext';
import { fmtInt, fmtPct } from '../utils/format';

export const DataHubPage: React.FC = () => {
  const { datasets, refreshWorkspaceAndDatasets, showToast, lang, setUploadModalOpen } = useApp();
  const activeDs = datasets.find((d) => d.is_active) || datasets[0] || null;

  const [minN, setMinN] = useState<number>(activeDs?.min_n || 300);
  const [weeks, setWeeks] = useState<number>(activeDs?.weeks_covered || 4);
  const [busy, setBusy] = useState<boolean>(false);

  const [baseId, setBaseId] = useState<number | ''>('');
  const [targetId, setTargetId] = useState<number | ''>('');
  const [compData, setCompData] = useState<any>(null);

  const zh = lang === 'zh';

  useEffect(() => {
    if (activeDs) {
      setMinN(activeDs.min_n);
      setWeeks(activeDs.weeks_covered);
    }
  }, [activeDs?.id]);

  useEffect(() => {
    if (datasets.length >= 2) {
      setTargetId(datasets[0].id);
      setBaseId(datasets[1].id);
    }
  }, [datasets.length]);

  useEffect(() => {
    if (baseId && targetId && baseId !== targetId) {
      apiFetch(`/api/datasets/compare?base_id=${baseId}&target_id=${targetId}`)
        .then(setCompData)
        .catch(() => setCompData(null));
    } else {
      setCompData(null);
    }
  }, [baseId, targetId]);

  const handleRerun = async () => {
    if (!activeDs) return;
    setBusy(true);
    try {
      await apiFetch(`/api/datasets/${activeDs.id}/settings`, {
        method: 'PATCH',
        body: JSON.stringify({
          min_n: Math.max(20, minN),
          weeks_covered: Math.max(0.5, weeks),
        }),
      });
      await refreshWorkspaceAndDatasets();
      showToast(zh ? '分析参数已更新并重算全量检验' : 'Analysis re-run with updated parameters');
    } catch (e: any) {
      showToast(e.message || 'Failed to update settings');
    } finally {
      setBusy(false);
    }
  };

  const handleSwitchActive = async (id: number) => {
    await apiFetch(`/api/datasets/${id}/activate`, { method: 'POST' });
    await refreshWorkspaceAndDatasets();
    showToast(zh ? '已切换当前活跃数据快照' : 'Switched active dataset snapshot');
  };

  const pillForLevel = (lv: string) => {
    if (lv === 'pass') return { bg: 'var(--good-soft)', fg: 'var(--good)', label: zh ? '通过' : 'Pass' };
    if (lv === 'warning') return { bg: 'var(--warn-soft)', fg: 'var(--warn)', label: zh ? '警告' : 'Warning' };
    if (lv === 'error') return { bg: 'var(--bad-soft)', fg: 'var(--bad)', label: zh ? '阻断错误' : 'Error' };
    return { bg: 'var(--info-soft)', fg: 'var(--info)', label: zh ? '提示' : 'Info' };
  };

  return (
    <div className="space-y-6">
      <SpotlightCard className="p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="text-xs font-bold uppercase tracking-wider text-gradient-brand">
              {zh ? '步骤 1 · 确定性数据体检流水线' : 'Step 1 · Deterministic Data Quality Gate'}
            </span>
            <h2 className="font-display text-xl font-extrabold mt-0.5">
              {activeDs ? `${activeDs.name} — ${activeDs.period_label}` : zh ? '未加载数据集' : 'No Dataset Loaded'}
            </h2>
          </div>

          <div className="flex items-center gap-2.5">
            {activeDs && (
              <span
                className="rounded-full px-3 py-1 text-xs font-bold"
                style={{
                  backgroundColor: activeDs.blocked
                    ? 'var(--bad-soft)'
                    : activeDs.has_warnings
                    ? 'var(--warn-soft)'
                    : 'var(--good-soft)',
                  color: activeDs.blocked ? 'var(--bad)' : activeDs.has_warnings ? 'var(--warn)' : 'var(--good)',
                }}
              >
                {activeDs.blocked
                  ? zh
                    ? '已阻断 (Blocked)'
                    : 'Blocked'
                  : activeDs.has_warnings
                  ? zh
                    ? '可用 · 含清洗告警'
                    : 'Usable with warnings'
                  : zh
                  ? '全部通过 (Passed)'
                  : 'Passed'}
              </span>
            )}
            <button
              type="button"
              onClick={() => setUploadModalOpen(true)}
              className="btn-aurora inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              {zh ? '上传新快照 / 字段映射' : 'Upload New Snapshot'}
            </button>
          </div>
        </div>

        {activeDs && (
          <>
            <div className="flex flex-wrap items-end gap-4 rounded-2xl border p-4" style={{ borderColor: 'var(--line)', backgroundColor: 'var(--surface-2)' }}>
              <label className="text-xs flex flex-col gap-1.5">
                <span className="font-semibold" style={{ color: 'var(--muted)' }}>
                  {zh ? '最小可靠对比样本量 (MIN_N)' : 'Smallest group to compare (attempts)'}
                </span>
                <input
                  type="number"
                  min={20}
                  step={50}
                  value={minN}
                  onChange={(e) => setMinN(Number(e.target.value) || 300)}
                  className="rounded-xl border px-3 py-2 text-sm font-num w-44"
                  style={{ borderColor: 'var(--line)', backgroundColor: 'var(--surface-solid)' }}
                />
              </label>

              <label className="text-xs flex flex-col gap-1.5">
                <span className="font-semibold" style={{ color: 'var(--muted)' }}>
                  {zh ? '当前导出覆盖周数估计 (WEEKS)' : 'Weeks covered by this export'}
                </span>
                <input
                  type="number"
                  min={0.5}
                  step={0.5}
                  value={weeks}
                  onChange={(e) => setWeeks(Number(e.target.value) || 4)}
                  className="rounded-xl border px-3 py-2 text-sm font-num w-44"
                  style={{ borderColor: 'var(--line)', backgroundColor: 'var(--surface-solid)' }}
                />
              </label>

              <button
                type="button"
                disabled={busy}
                onClick={handleRerun}
                className="glass-card inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-bold cursor-pointer hover:border-[var(--accent)]"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-indigo-400 ${busy ? 'animate-spin' : ''}`} />
                {zh ? '重新运行分析' : 'Re-run analysis'}
              </button>

              <div className="ml-auto flex flex-wrap gap-1.5 text-[11px]">
                <span
                  className="rounded-full px-2.5 py-1 font-semibold"
                  style={{
                    backgroundColor: activeDs.has_timestamp ? 'var(--good-soft)' : 'var(--paper)',
                    color: activeDs.has_timestamp ? 'var(--good)' : 'var(--muted)',
                  }}
                >
                  {activeDs.has_timestamp ? '✓ Timestamp Telemetry' : '○ Assumed Weekly Span'}
                </span>
                <span
                  className="rounded-full px-2.5 py-1 font-semibold"
                  style={{
                    backgroundColor: activeDs.has_user_id ? 'var(--good-soft)' : 'var(--paper)',
                    color: activeDs.has_user_id ? 'var(--good)' : 'var(--muted)',
                  }}
                >
                  {activeDs.has_user_id ? '✓ Cross-Device Visitor ID' : '○ Unlinked Sessions'}
                </span>
                <span
                  className="rounded-full px-2.5 py-1 font-semibold"
                  style={{
                    backgroundColor: activeDs.has_revenue ? 'var(--good-soft)' : 'var(--paper)',
                    color: activeDs.has_revenue ? 'var(--good)' : 'var(--muted)',
                  }}
                >
                  {activeDs.has_revenue ? `✓ Exact Order Value ($${activeDs.avg_order_value})` : '○ Workspace Default AOV'}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {activeDs.checks.map((c) => {
                const st = pillForLevel(c.level);
                return (
                  <div
                    key={c.id}
                    className="hover-lift-tile rounded-xl border p-3.5 flex items-start gap-3 text-xs sm:text-sm cursor-default"
                    style={{ borderColor: 'var(--line)', backgroundColor: 'var(--surface-2)' }}
                  >
                    <div className="shrink-0 flex flex-col items-center gap-1">
                      <span
                        className="rounded-lg px-2.5 py-0.5 text-[11px] font-bold whitespace-nowrap"
                        style={{ backgroundColor: st.bg, color: st.fg }}
                      >
                        {c.id} · {st.label}
                      </span>
                    </div>
                    <div className="min-w-0">
                      <div className="font-bold">{c.title}</div>
                      <div className="text-xs mt-0.5 leading-relaxed" style={{ color: 'var(--muted)' }}>
                        {c.detail}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </SpotlightCard>

      <SpotlightCard delay={0.1} className="p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Database className="w-5 h-5 text-cyan-400" />
          <h3 className="font-display text-lg font-extrabold">
            {zh ? '历史预订导出快照库 (Multi-Week Snapshot Registry)' : 'Dataset Snapshot History'}
          </h3>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs sm:text-sm">
            <thead>
              <tr className="border-b text-xs uppercase" style={{ borderColor: 'var(--line)', color: 'var(--muted)' }}>
                <th className="py-2.5 text-left">{zh ? '快照文件 / 周期' : 'Snapshot / Period'}</th>
                <th className="py-2.5 text-right">{zh ? '有效尝试数' : 'Usable Rows'}</th>
                <th className="py-2.5 text-right">{zh ? '完单率' : 'Booking Rate'}</th>
                <th className="py-2.5 text-right">{zh ? '周期(周)' : 'Weeks'}</th>
                <th className="py-2.5 text-left">{zh ? '上传人' : 'Uploaded By'}</th>
                <th className="py-2.5 text-right">{zh ? '状态' : 'Action'}</th>
              </tr>
            </thead>
            <tbody>
              {datasets.map((d) => (
                <tr key={d.id} className="border-b last:border-0 hover:bg-indigo-500/5 transition" style={{ borderColor: 'var(--line)' }}>
                  <td className="py-3">
                    <div className="font-bold">{d.name}</div>
                    <div className="text-xs" style={{ color: 'var(--muted)' }}>
                      {d.period_label}
                    </div>
                  </td>
                  <td className="py-3 text-right font-num">{fmtInt(d.usable_rows)}</td>
                  <td className="py-3 text-right font-num font-bold text-emerald-400">{d.blocked ? '—' : fmtPct(d.booking_rate)}</td>
                  <td className="py-3 text-right font-num">{d.weeks_covered}</td>
                  <td className="py-3 text-xs" style={{ color: 'var(--muted)' }}>
                    {d.uploaded_by_name}
                  </td>
                  <td className="py-3 text-right">
                    {d.is_active ? (
                      <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold whitespace-nowrap" style={{ backgroundColor: 'var(--good-soft)', color: 'var(--good)' }}>
                        <CheckCircle2 className="w-3 h-3" /> {zh ? '当前使用' : 'Active'}
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleSwitchActive(d.id)}
                        className="rounded-lg border px-2.5 py-1 text-xs font-bold cursor-pointer hover:border-[var(--accent)]"
                        style={{ borderColor: 'var(--line)' }}
                      >
                        {zh ? '切换至此快照' : 'Activate'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </SpotlightCard>

      {datasets.filter((d) => !d.blocked).length >= 2 && (
        <SpotlightCard delay={0.16} className="p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <ArrowLeftRight className="w-5 h-5 text-violet-400" />
              <h3 className="font-display text-lg font-extrabold">
                {zh ? '多期快照转化率环比对比' : 'Multi-Snapshot Conversion Trend Comparison'}
              </h3>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <select
                value={baseId}
                onChange={(e) => setBaseId(Number(e.target.value))}
                className="rounded-xl border px-3 py-1.5"
                style={{ borderColor: 'var(--line)', backgroundColor: 'var(--surface-solid)' }}
              >
                {datasets
                  .filter((d) => !d.blocked)
                  .map((d) => (
                    <option key={d.id} value={d.id}>
                      Base: {d.name} (#{d.id})
                    </option>
                  ))}
              </select>
              <span>→</span>
              <select
                value={targetId}
                onChange={(e) => setTargetId(Number(e.target.value))}
                className="rounded-xl border px-3 py-1.5"
                style={{ borderColor: 'var(--line)', backgroundColor: 'var(--surface-solid)' }}
              >
                {datasets
                  .filter((d) => !d.blocked)
                  .map((d) => (
                    <option key={d.id} value={d.id}>
                      Target: {d.name} (#{d.id})
                    </option>
                  ))}
              </select>
            </div>
          </div>

          {compData && (
            <div className="overflow-x-auto">
              <table className="w-full text-xs sm:text-sm">
                <thead>
                  <tr className="border-b text-xs uppercase" style={{ borderColor: 'var(--line)', color: 'var(--muted)' }}>
                    <th className="py-2 text-left">{zh ? '核心切片' : 'Key Funnel Slice'}</th>
                    <th className="py-2 text-right">{zh ? '基期转化率' : 'Base Rate'}</th>
                    <th className="py-2 text-right">{zh ? '当期转化率' : 'Target Rate'}</th>
                    <th className="py-2 text-right">{zh ? '百分点变化 (Δ)' : 'Delta (pts)'}</th>
                  </tr>
                </thead>
                <tbody>
                  {compData.deltas.map((r: any) => (
                    <tr key={r.segment} className="border-b last:border-0" style={{ borderColor: 'var(--line)' }}>
                      <td className="py-2.5 font-semibold">{r.segment}</td>
                      <td className="py-2.5 text-right font-num">
                        {fmtPct(r.base_rate)} <span style={{ color: 'var(--muted)' }}>({fmtInt(r.base_attempts)})</span>
                      </td>
                      <td className="py-2.5 text-right font-num">
                        {fmtPct(r.target_rate)} <span style={{ color: 'var(--muted)' }}>({fmtInt(r.target_attempts)})</span>
                      </td>
                      <td
                        className="py-2.5 text-right font-num font-bold"
                        style={{ color: r.delta_pts > 0 ? 'var(--good)' : r.delta_pts < 0 ? 'var(--bad)' : 'var(--muted)' }}
                      >
                        {r.delta_pts >= 0 ? `+${r.delta_pts.toFixed(2)}` : r.delta_pts.toFixed(2)} pts
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </SpotlightCard>
      )}
    </div>
  );
};
