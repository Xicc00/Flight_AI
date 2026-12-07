import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ClipboardCheck,
  Clock,
  Download,
  ExternalLink,
  FileText,
  HardDrive,
  RotateCcw,
  Save,
  ShieldCheck,
} from 'lucide-react';
import { apiFetch, openAuthedHtml } from '../api/client';
import { SpotlightCard } from '../components/MotionPrimitives';
import { useApp } from '../context/AppContext';
import { fmtCurrency, fmtInt, fmtPct } from '../utils/format';

const VERDICT_STYLE: Record<string, { bg: string; fg: string }> = {
  healthy: { bg: 'var(--good-soft)', fg: 'var(--good)' },
  watch: { bg: 'var(--warn-soft)', fg: 'var(--warn)' },
  retrain: { bg: 'var(--bad-soft)', fg: 'var(--bad)' },
  in_sample: { bg: 'var(--surface-2)', fg: 'var(--muted)' },
  unknown: { bg: 'var(--surface-2)', fg: 'var(--muted)' },
};

const PSI_STYLE: Record<string, string> = { stable: 'var(--good)', moderate: 'var(--warn)', major: 'var(--bad)' };

const pctOrDash = (x: number | null | undefined, d = 0) => (x == null ? '—' : fmtPct(x, d));

const Kpi: React.FC<{ label: string; value: string; sub: string; icon: React.ReactNode }> = ({ label, value, sub, icon }) => (
  <SpotlightCard className="p-4 space-y-1">
    <div className="flex items-center gap-2 text-xs" style={{ color: 'var(--muted)' }}>
      {icon}
      <span>{label}</span>
    </div>
    <div className="font-display text-2xl font-extrabold font-num">{value}</div>
    <div className="text-xs leading-snug" style={{ color: 'var(--muted)' }}>
      {sub}
    </div>
  </SpotlightCard>
);

export const PilotMetricsPage: React.FC = () => {
  const { workspace, lang, showToast, dataVersion, refreshWorkspaceAndDatasets, bumpDataVersion } = useApp();
  const zh = lang === 'zh';
  const isAdmin = workspace?.role === 'admin';
  const currency = workspace?.currency || 'USD';

  const [pilot, setPilot] = useState<any>(null);
  const [health, setHealth] = useState<any>(null);
  const [reports, setReports] = useState<any[]>([]);
  const [ops, setOps] = useState<{ jobs: any; backups: any[] } | null>(null);
  const [hours, setHours] = useState<string>('3');
  const [cost, setCost] = useState<string>('25');
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [p, h, r] = await Promise.all([
        apiFetch('/api/metrics/pilot'),
        apiFetch('/api/metrics/model-health'),
        apiFetch<any[]>('/api/reports'),
      ]);
      setPilot(p);
      setHealth(h);
      setReports(r);
      setHours(String(p.time_saved.hours_per_report));
      setCost(String(p.time_saved.staff_cost_per_hour));
    } catch (e: any) {
      showToast(e.message || 'Failed to load pilot metrics');
    }
    if (isAdmin) {
      try {
        const [jobs, backups] = await Promise.all([apiFetch('/api/admin/jobs'), apiFetch('/api/admin/backups')]);
        setOps({ jobs, backups: backups.backups || [] });
      } catch {
        setOps(null); // not a platform admin
      }
    }
  }, [isAdmin, showToast]);

  useEffect(() => {
    load();
  }, [load, dataVersion, workspace?.id]);

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    try {
      await fn();
    } catch (e: any) {
      showToast(e.message || 'Failed');
    } finally {
      setBusy(null);
    }
  };

  const saveAssumptions = () =>
    run('assumptions', async () => {
      await apiFetch('/api/workspaces/current', {
        method: 'PATCH',
        body: JSON.stringify({ hours_per_report: Number(hours), staff_cost_per_hour: Number(cost) }),
      });
      await refreshWorkspaceAndDatasets();
      await load();
      showToast(zh ? '已保存时间与成本假设' : 'Saved time and cost assumptions');
    });

  const saveReport = () =>
    run('save', async () => {
      const r = await apiFetch('/api/reports', { method: 'POST' });
      await load();
      showToast(zh ? `已保存周报：${r.title}` : `Saved report: ${r.title}`);
    });

  const makeBackup = () =>
    run('backup', async () => {
      const r = await apiFetch('/api/admin/backups', { method: 'POST' });
      await load();
      showToast(zh ? `已备份：${r.file}` : `Backup made: ${r.file}`);
    });

  const resetDemo = () => {
    const ok = window.confirm(
      zh
        ? '把演示工作空间恢复到初始状态？会删除上传的数据、训练的模型、实验和周报（示例 EXP-001 会保留）。'
        : 'Restore the demo workspace to its first-start state? Uploaded data, trained models, experiments and reports are deleted (example EXP-001 is kept).'
    );
    if (!ok) return;
    run('reset', async () => {
      await apiFetch('/api/admin/demo-reset', { method: 'POST' });
      await refreshWorkspaceAndDatasets();
      bumpDataVersion();
      showToast(zh ? '演示工作空间已恢复' : 'Demo workspace restored');
    });
  };

  if (!pilot) {
    return (
      <div className="text-sm py-16 text-center" style={{ color: 'var(--muted)' }}>
        {zh ? '正在加载试点指标…' : 'Loading pilot metrics…'}
      </div>
    );
  }

  const ex = pilot.experiments;
  const ag = pilot.agent;
  const ts = pilot.time_saved;
  const usage = pilot.ai_usage;
  const activity: any[] = pilot.weekly_activity || [];
  const maxAct = Math.max(1, ...activity.map((w) => w.drafts + w.experiments + w.reports));
  const verdict = health?.verdict;
  const vStyle = VERDICT_STYLE[verdict?.level || 'unknown'] || VERDICT_STYLE.unknown;

  return (
    <div className="space-y-6">
      {/* Header */}
      <SpotlightCard className="p-6 space-y-2">
        <span className="text-xs font-medium text-[var(--muted)]">{zh ? '经营 · 试点验证' : 'Business · Pilot evidence'}</span>
        <h2 className="font-display text-xl font-extrabold">
          {zh ? '这个工具真的有用吗？用真实使用记录回答' : 'Is the assistant working? Answered from real usage'}
        </h2>
        <p className="text-sm leading-relaxed" style={{ color: 'var(--muted)' }}>
          {zh
            ? '这里是精益画布上的关键指标：挽回活动和对照组相比真实多出的订单和利润、实验胜率、AI 草稿被采用的比例、节省的分析时间，以及模型在新数据上是否还可靠。所有数字都来自这个工作空间的记录，由代码计算。'
            : 'These are the key metrics from the Lean Canvas: extra bookings and profit that win-back campaigns really added compared with their hold-out groups, test win rate, how many AI drafts are used, analyst time saved, and whether the model still holds up on new data. Every number comes from this workspace’s records and is computed by code.'}
          {pilot.example_entries_excluded > 0 && (
            <>
              {' '}
              {zh
                ? `示例条目（${pilot.example_entries_excluded} 条，如 EXP-001、CMP-001）不计入。`
                : `Example entries (${pilot.example_entries_excluded}, e.g. EXP-001 and CMP-001) are not counted.`}
            </>
          )}
        </p>
      </SpotlightCard>

      {/* Win-back campaigns: the main value claim, measured against hold-out groups */}
      {pilot.campaigns && (
        <SpotlightCard className="p-6 space-y-3">
          <h3 className="font-display text-base font-bold">{zh ? '挽回活动：和对照组比，真实多出了多少？' : 'Win-back campaigns: what they really added (vs hold-out)'}</h3>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-sm">
            <div className="rounded-xl border p-3" style={{ borderColor: 'var(--line)' }}>
              <div className="text-xs" style={{ color: 'var(--muted)' }}>{zh ? '已完成的活动' : 'Finished campaigns'}</div>
              <div className="font-num font-bold">
                {pilot.campaigns.finished} / {pilot.campaigns.logged}
              </div>
            </div>
            <div className="rounded-xl border p-3" style={{ borderColor: 'var(--line)' }}>
              <div className="text-xs" style={{ color: 'var(--muted)' }}>{zh ? '多挽回的订单（实测）' : 'Extra bookings (measured)'}</div>
              <div className="font-num font-bold">{fmtInt(pilot.campaigns.incremental_bookings)}</div>
            </div>
            <div className="rounded-xl border p-3" style={{ borderColor: 'var(--line)' }}>
              <div className="text-xs" style={{ color: 'var(--muted)' }}>{zh ? '多出的利润 · 投入产出比' : 'Extra profit · return'}</div>
              <div className="font-num font-bold">
                {fmtCurrency(pilot.campaigns.incremental_profit, currency)} · {pilot.campaigns.roi == null ? '—' : `${pilot.campaigns.roi.toFixed(1)}×`}
              </div>
            </div>
            <div className="rounded-xl border p-3" style={{ borderColor: 'var(--line)' }}>
              <div className="text-xs" style={{ color: 'var(--muted)' }}>{zh ? '每月多出的利润 vs 月费 $99' : 'Extra profit per month vs $99 fee'}</div>
              <div className="font-num font-bold" style={{ color: pilot.campaigns.covers_fee ? 'var(--good)' : pilot.campaigns.covers_fee === false ? 'var(--warn)' : undefined }}>
                {pilot.campaigns.covers_fee == null ? '—' : fmtCurrency(pilot.campaigns.monthly_incremental_profit, currency)}
              </div>
            </div>
          </div>
          <p className="text-xs" style={{ color: 'var(--muted)' }}>
            {pilot.campaigns.finished === 0
              ? zh
                ? '还没有记录结果的真实活动（示例 CMP-001 不计入）。这是证明产品价值最直接的指标：在「挽回活动与效果验证」页面记录第一次活动的结果。'
                : 'No real campaign has results yet (the example CMP-001 is not counted). This is the most direct proof of value: record the first campaign’s results on the Campaigns page.'
              : zh
                ? `有效的方式：${pilot.campaigns.worked_actions.join('、') || '暂无（p < 0.05）'}。`
                : `Follow-ups that worked (p < 0.05): ${pilot.campaigns.worked_actions.join(', ') || 'none yet'}.`}
          </p>
        </SpotlightCard>
      )}

      {/* KPI row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Kpi
          icon={<ShieldCheck className="w-3.5 h-3.5" />}
          label={zh ? '实验获批率' : 'Approval rate'}
          value={pctOrDash(ex.approval_rate)}
          sub={zh ? `${ex.approved} 批准 · ${ex.rejected} 拒绝` : `${ex.approved} approved · ${ex.rejected} rejected`}
        />
        <Kpi
          icon={<Activity className="w-3.5 h-3.5" />}
          label={zh ? '实验胜率' : 'Test win rate'}
          value={pctOrDash(ex.win_rate)}
          sub={
            zh
              ? `${ex.with_result} 个有结果 · ${ex.wins} 胜 · ${ex.no_difference} 无差异`
              : `${ex.with_result} with results · ${ex.wins} won · ${ex.no_difference} no difference`
          }
        />
        <Kpi
          icon={<ClipboardCheck className="w-3.5 h-3.5" />}
          label={zh ? 'AI 草稿采用率' : 'Draft adoption'}
          value={pctOrDash(ag.adoption_rate)}
          sub={
            zh
              ? `${ag.drafts} 份草稿中 ${ag.drafts_logged_as_experiments} 份变成了活动或实验`
              : `${ag.drafts_logged_as_experiments} of ${ag.drafts} drafts became campaigns or experiments`
          }
        />
        <Kpi
          icon={<Clock className="w-3.5 h-3.5" />}
          label={zh ? '节省的分析时间' : 'Analyst time saved'}
          value={`${ts.hours_saved} h`}
          sub={
            zh
              ? `${ts.report_weeks} 周周报 × ${ts.hours_per_report} 小时 ≈ ${fmtCurrency(ts.value, currency)}`
              : `${ts.report_weeks} weekly reports × ${ts.hours_per_report} h ≈ ${fmtCurrency(ts.value, currency)}`
          }
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Experiments & learning loop */}
        <SpotlightCard className="lg:col-span-7 p-6 space-y-4">
          <h3 className="font-display text-base font-bold">{zh ? '实验结果与学习闭环' : 'Experiment outcomes & learning loop'}</h3>
          <div className="overflow-x-auto rounded-xl border" style={{ borderColor: 'var(--line)' }}>
            <table className="w-full text-xs sm:text-sm">
              <thead>
                <tr className="border-b text-xs" style={{ borderColor: 'var(--line)', color: 'var(--muted)', backgroundColor: 'var(--surface-2)' }}>
                  <th className="py-2 px-3 text-left">{zh ? '建议来源' : 'Drafted by'}</th>
                  <th className="py-2 px-3 text-right">{zh ? '记录' : 'Logged'}</th>
                  <th className="py-2 px-3 text-right">{zh ? '获批率' : 'Approved'}</th>
                  <th className="py-2 px-3 text-right">{zh ? '有结果' : 'With result'}</th>
                  <th className="py-2 px-3 text-right">{zh ? '胜率' : 'Win rate'}</th>
                </tr>
              </thead>
              <tbody>
                {(['ai', 'rules'] as const).map((src) => {
                  const g = ag.by_source[src];
                  return (
                    <tr key={src} className="border-b last:border-0" style={{ borderColor: 'var(--line)' }}>
                      <td className="py-2 px-3">{src === 'ai' ? (zh ? 'AI 智能体（大模型）' : 'AI agent (LLM)') : zh ? '规则（无大模型）' : 'Rules (no LLM)'}</td>
                      <td className="py-2 px-3 text-right font-num">{g.logged}</td>
                      <td className="py-2 px-3 text-right font-num">{pctOrDash(g.approval_rate)}</td>
                      <td className="py-2 px-3 text-right font-num">{g.with_result}</td>
                      <td className="py-2 px-3 text-right font-num">{pctOrDash(g.win_rate)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
            <div className="rounded-xl border p-3" style={{ borderColor: 'var(--line)' }}>
              <div className="text-xs" style={{ color: 'var(--muted)' }}>{zh ? '胜出实验的平均提升' : 'Average winning lift'}</div>
              <div className="font-num font-bold">{ex.avg_winning_lift == null ? '—' : `+${(100 * ex.avg_winning_lift).toFixed(1)}%`}</div>
            </div>
            <div className="rounded-xl border p-3" style={{ borderColor: 'var(--line)' }}>
              <div className="text-xs" style={{ color: 'var(--muted)' }}>{zh ? '胜出改动每月多出的预订（估）' : 'Extra bookings / month from wins (est.)'}</div>
              <div className="font-num font-bold">{fmtInt(ex.est_extra_bookings_per_month)}</div>
            </div>
            <div className="rounded-xl border p-3" style={{ borderColor: 'var(--line)' }}>
              <div className="text-xs" style={{ color: 'var(--muted)' }}>{zh ? '真实大模型草稿' : 'Live-LLM drafts'}</div>
              <div className="font-num font-bold">
                {ag.live_llm_drafts} / {ag.drafts}
              </div>
            </div>
          </div>
          <div className="space-y-1.5">
            <div className="text-xs font-semibold" style={{ color: 'var(--muted)' }}>
              {zh ? '被拒绝的理由（智能体下次起草时会参考）' : 'Why suggestions were rejected (the agent reads these before its next draft)'}
            </div>
            {ag.rejection_notes.length === 0 ? (
              <div className="text-xs" style={{ color: 'var(--muted)' }}>{zh ? '还没有被拒绝的实验。' : 'No rejected experiments yet.'}</div>
            ) : (
              <ul className="text-xs space-y-1">
                {ag.rejection_notes.map((n: any) => (
                  <li key={n.exp_code} className="rounded-lg border px-2.5 py-1.5" style={{ borderColor: 'var(--line)' }}>
                    <b>{n.exp_code}</b> · {n.pattern_label}: {n.note || (zh ? '（未填写理由）' : '(no reason given)')}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </SpotlightCard>

        {/* Time saved & ROI */}
        <SpotlightCard className="lg:col-span-5 p-6 space-y-4">
          <h3 className="font-display text-base font-bold">{zh ? '节省时间与付费回本' : 'Time saved vs. subscription'}</h3>
          <p className="text-xs leading-relaxed" style={{ color: 'var(--muted)' }}>
            {zh
              ? `每周一份周报代替一次手工分析。按每份 ${ts.hours_per_report} 小时、每小时 ${fmtCurrency(ts.staff_cost_per_hour, currency)} 计算；每周重复保存只算一次。`
              : `Each weekly report replaces one manual analysis. Counted at ${ts.hours_per_report} h per report and ${fmtCurrency(ts.staff_cost_per_hour, currency)} per hour; saving twice in a week counts once.`}
          </p>
          <div className="grid grid-cols-2 gap-3 text-sm">
            <div className="rounded-xl border p-3" style={{ borderColor: 'var(--line)' }}>
              <div className="text-xs" style={{ color: 'var(--muted)' }}>{zh ? '每月节省价值' : 'Value per month'}</div>
              <div className="font-num font-bold">{fmtCurrency(ts.monthly_value, currency)}</div>
            </div>
            <div className="rounded-xl border p-3" style={{ borderColor: 'var(--line)' }}>
              <div className="text-xs" style={{ color: 'var(--muted)' }}>{zh ? '订阅价（精益画布假设）' : 'Price (Lean Canvas)'}</div>
              <div className="font-num font-bold">${ts.price_per_month} / {zh ? '月' : 'mo'}</div>
            </div>
          </div>
          <div
            className="rounded-xl px-3 py-2 text-xs font-semibold"
            style={{
              backgroundColor: ts.covers_fee == null ? 'var(--surface-2)' : ts.covers_fee ? 'var(--good-soft)' : 'var(--warn-soft)',
              color: ts.covers_fee == null ? 'var(--muted)' : ts.covers_fee ? 'var(--good)' : 'var(--warn)',
            }}
          >
            {ts.covers_fee == null
              ? zh
                ? '还没有保存的周报：保存后这里会显示是否回本。'
                : 'No saved reports yet: save one to see whether the time saved covers the price.'
              : ts.covers_fee
                ? zh
                  ? '节省的时间价值已覆盖订阅价。'
                  : 'The time saved is worth more than the price.'
                : zh
                  ? `还没回本：每月需节省约 ${ts.break_even_hours_per_month} 小时。`
                  : `Not yet covering the price: about ${ts.break_even_hours_per_month} h a month are needed.`}
          </div>
          {isAdmin ? (
            <div className="grid grid-cols-2 gap-2 items-end text-xs">
              <label className="space-y-1">
                <span style={{ color: 'var(--muted)' }}>{zh ? '每份周报节省小时' : 'Hours per report'}</span>
                <input
                  type="number"
                  min={0}
                  max={80}
                  step={0.5}
                  value={hours}
                  onChange={(e) => setHours(e.target.value)}
                  className="w-full rounded-lg border px-2 py-1.5 font-num"
                  style={{ borderColor: 'var(--line)', backgroundColor: 'var(--surface-solid)', color: 'var(--ink)' }}
                />
              </label>
              <label className="space-y-1">
                <span style={{ color: 'var(--muted)' }}>{zh ? `每小时人力成本（${currency}）` : `Staff cost per hour (${currency})`}</span>
                <input
                  type="number"
                  min={0}
                  max={10000}
                  step={1}
                  value={cost}
                  onChange={(e) => setCost(e.target.value)}
                  className="w-full rounded-lg border px-2 py-1.5 font-num"
                  style={{ borderColor: 'var(--line)', backgroundColor: 'var(--surface-solid)', color: 'var(--ink)' }}
                />
              </label>
              <button
                type="button"
                onClick={saveAssumptions}
                disabled={busy === 'assumptions'}
                className="col-span-2 flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 font-semibold cursor-pointer disabled:opacity-50"
                style={{ borderColor: 'var(--line)' }}
              >
                <Save className="w-3.5 h-3.5" />
                {zh ? '保存假设' : 'Save assumptions'}
              </button>
            </div>
          ) : (
            <div className="text-xs" style={{ color: 'var(--muted)' }}>
              {zh ? '只有管理员可以修改这两个假设。' : 'Only an Admin can change these two assumptions.'}
            </div>
          )}
          {usage && (
            <div className="text-xs border-t pt-3" style={{ borderColor: 'var(--line)', color: 'var(--muted)' }}>
              {zh
                ? `大模型用量：你本小时 ${usage.user_hour_used}/${usage.user_hour_limit || '∞'} 次 · 全站今天 ${usage.day_used}/${usage.day_limit || '∞'} 次。达到上限时自动改用规则草稿。`
                : `AI usage: you ${usage.user_hour_used}/${usage.user_hour_limit || '∞'} this hour · server ${usage.day_used}/${usage.day_limit || '∞'} today. At the limit, drafts fall back to rules.`}
            </div>
          )}
        </SpotlightCard>
      </div>

      {/* Model health & drift */}
      <SpotlightCard className="p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="font-display text-base font-bold">{zh ? '模型健康与数据漂移' : 'Model health & data drift'}</h3>
          {verdict && (
            <span className="rounded-full px-3 py-1 text-xs font-semibold" style={{ backgroundColor: vStyle.bg, color: vStyle.fg }}>
              {verdict.level === 'healthy'
                ? zh ? '健康' : 'Healthy'
                : verdict.level === 'watch'
                  ? zh ? '需关注' : 'Watch'
                  : verdict.level === 'retrain'
                    ? zh ? '建议重新训练' : 'Retrain'
                    : verdict.level === 'in_sample'
                      ? zh ? '训练数据自测' : 'Training data'
                      : zh ? '未知' : 'Unknown'}
            </span>
          )}
        </div>
        {!health?.available ? (
          <div className="text-sm" style={{ color: 'var(--muted)' }}>{health?.message}</div>
        ) : (
          <>
            <p className="text-xs leading-relaxed" style={{ color: 'var(--muted)' }}>
              {zh
                ? `模型「${health.model.name}」在训练时的 20% 留出集上的表现，对比它给当前数据「${health.dataset.name}」打分的表现。`
                : `Model “${health.model.name}” on its 20% hold-out test when it was trained, compared with how it ranks the current export “${health.dataset.name}”.`}{' '}
              {verdict?.message}
            </p>
            <div className="overflow-x-auto rounded-xl border" style={{ borderColor: 'var(--line)' }}>
              <table className="w-full text-xs sm:text-sm">
                <thead>
                  <tr className="border-b text-xs" style={{ borderColor: 'var(--line)', color: 'var(--muted)', backgroundColor: 'var(--surface-2)' }}>
                    <th className="py-2 px-3 text-left"></th>
                    <th className="py-2 px-3 text-right">ROC-AUC</th>
                    <th className="py-2 px-3 text-right">{zh ? '分数前 20% 出票率' : 'Top-fifth booking rate'}</th>
                    <th className="py-2 px-3 text-right">{zh ? '整体出票率' : 'Overall rate'}</th>
                    <th className="py-2 px-3 text-right">{zh ? '行数' : 'Rows'}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="border-b" style={{ borderColor: 'var(--line)' }}>
                    <td className="py-2 px-3">{zh ? '训练时留出集' : 'Hold-out test at training'}</td>
                    <td className="py-2 px-3 text-right font-num">{health.model.holdout_auc?.toFixed(3) ?? '—'}</td>
                    <td className="py-2 px-3 text-right font-num">{pctOrDash(health.model.holdout_top20_rate, 1)}</td>
                    <td className="py-2 px-3 text-right font-num">{pctOrDash(health.model.holdout_base_rate, 1)}</td>
                    <td className="py-2 px-3 text-right font-num">{fmtInt(health.model.holdout_rows)}</td>
                  </tr>
                  <tr>
                    <td className="py-2 px-3">
                      {zh ? '当前数据' : 'Current export'}
                      {health.same_data_as_training && (
                        <span className="ml-1.5 text-[11px]" style={{ color: 'var(--muted)' }}>
                          ({zh ? '即训练数据，偏乐观' : 'its own training data, optimistic'})
                        </span>
                      )}
                    </td>
                    <td className="py-2 px-3 text-right font-num">{health.current.auc?.toFixed(3) ?? '—'}</td>
                    <td className="py-2 px-3 text-right font-num">{pctOrDash(health.current.top_rate, 1)}</td>
                    <td className="py-2 px-3 text-right font-num">{pctOrDash(health.current.base_rate, 1)}</td>
                    <td className="py-2 px-3 text-right font-num">{fmtInt(health.current.rows)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            {health.drift.length > 0 ? (
              <div className="space-y-1.5">
                <div className="text-xs font-semibold" style={{ color: 'var(--muted)' }}>
                  {zh
                    ? `旅客结构变化（PSI，对比训练数据 ${health.model.trained_on}）：< 0.1 稳定，0.1–0.25 中等，≥ 0.25 明显`
                    : `Traveler-mix shift (PSI vs training data ${health.model.trained_on}): < 0.1 stable, 0.1–0.25 moderate, ≥ 0.25 major`}
                </div>
                <div className="overflow-x-auto rounded-xl border" style={{ borderColor: 'var(--line)' }}>
                  <table className="w-full text-xs">
                    <tbody>
                      {health.drift.slice(0, 8).map((d: any) => (
                        <tr key={d.dimension} className="border-b last:border-0" style={{ borderColor: 'var(--line)' }}>
                          <td className="py-1.5 px-3">{d.label}</td>
                          <td className="py-1.5 px-3 text-right font-num font-bold" style={{ color: PSI_STYLE[d.level] }}>
                            {d.psi.toFixed(3)}
                          </td>
                          <td className="py-1.5 px-3" style={{ color: 'var(--muted)' }}>
                            {d.largest_shift.value}: {fmtPct(d.largest_shift.training_share)} → {fmtPct(d.largest_shift.current_share)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <div className="text-xs" style={{ color: 'var(--muted)' }}>
                {health.same_data_as_training
                  ? zh
                    ? '当前数据就是模型的训练数据。上传一份更新的导出，这里会显示旅客结构有没有变化，以及模型是否需要重新训练。'
                    : 'The current export is the model’s training data. Upload a newer export to see whether the traveler mix has moved and whether the model needs retraining.'
                  : zh
                    ? '找不到模型的训练数据，无法计算漂移。'
                    : 'The model’s training data is not in this workspace, so drift cannot be computed.'}
              </div>
            )}
          </>
        )}
      </SpotlightCard>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Weekly reports */}
        <SpotlightCard className="lg:col-span-7 p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-base font-bold">{zh ? '每周一页报告' : 'Weekly one-page reports'}</h3>
            <div className="flex flex-wrap gap-2 text-xs">
              <button
                type="button"
                onClick={() => run('open', () => openAuthedHtml('/api/reports/current.html'))}
                className="flex items-center gap-1.5 rounded-lg border px-3 py-1.5 font-semibold cursor-pointer"
                style={{ borderColor: 'var(--line)' }}
              >
                <ExternalLink className="w-3.5 h-3.5" />
                {zh ? '查看本周报告' : "Open this week's report"}
              </button>
              <button
                type="button"
                onClick={saveReport}
                disabled={busy === 'save'}
                className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold cursor-pointer disabled:opacity-50"
                style={{ backgroundColor: 'var(--signal)', color: 'var(--signal-ink)' }}
              >
                <Save className="w-3.5 h-3.5" />
                {zh ? '保存本周报告' : 'Save this week'}
              </button>
            </div>
          </div>
          <p className="text-xs" style={{ color: 'var(--muted)' }}>
            {zh
              ? '服务器每周一早上自动为每个工作空间保存一份（规则生成，不消耗大模型额度）。报告可以打印或另存为 PDF。'
              : 'The server also saves one for every workspace each Monday morning (rule-based, no AI credits used). Reports can be printed or saved as PDF.'}
          </p>
          {reports.length === 0 ? (
            <div className="text-xs" style={{ color: 'var(--muted)' }}>{zh ? '还没有保存的报告。' : 'No saved reports yet.'}</div>
          ) : (
            <ul className="space-y-1.5 text-xs">
              {reports.slice(0, 12).map((r) => (
                <li key={r.id} className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2" style={{ borderColor: 'var(--line)' }}>
                  <span className="flex items-center gap-2 min-w-0">
                    <FileText className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--muted)' }} />
                    <span className="truncate">
                      <b>{r.title}</b>
                      <span style={{ color: 'var(--muted)' }}>
                        {' '}
                        · {r.source === 'ai' ? (zh ? 'AI 起草' : 'AI draft') : zh ? '规则' : 'rules'} · {r.created_by_name}
                      </span>
                    </span>
                  </span>
                  <span className="flex gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => run(`o${r.id}`, () => openAuthedHtml(`/api/reports/${r.id}.html`))}
                      className="rounded-md border p-1 cursor-pointer"
                      style={{ borderColor: 'var(--line)' }}
                      title={zh ? '打开' : 'Open'}
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        run(`d${r.id}`, () => openAuthedHtml(`/api/reports/${r.id}.html`, { download: `flightpulse-report-${r.week_label}.html` }))
                      }
                      className="rounded-md border p-1 cursor-pointer"
                      style={{ borderColor: 'var(--line)' }}
                      title={zh ? '下载' : 'Download'}
                    >
                      <Download className="w-3.5 h-3.5" />
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </SpotlightCard>

        {/* Weekly activity */}
        <SpotlightCard className="lg:col-span-5 p-6 space-y-3">
          <h3 className="font-display text-base font-bold">{zh ? '最近 8 周的使用' : 'Use over the last 8 weeks'}</h3>
          <div className="flex items-end gap-2 h-32" role="img" aria-label={zh ? '每周草稿、实验和报告数量' : 'Drafts, experiments and reports per week'}>
            {activity.map((w) => {
              const total = w.drafts + w.experiments + w.reports;
              return (
                <div key={w.week} className="flex-1 flex flex-col items-center gap-1" title={`${w.week}: ${w.drafts} drafts, ${w.experiments} experiments, ${w.reports} reports`}>
                  <div className="w-full flex flex-col-reverse rounded-md overflow-hidden" style={{ height: `${(total / maxAct) * 100}%`, minHeight: total ? 4 : 1, backgroundColor: total ? undefined : 'var(--line)' }}>
                    <div style={{ flex: w.drafts, backgroundColor: 'var(--accent)' }} />
                    <div style={{ flex: w.experiments, backgroundColor: 'var(--good)' }} />
                    <div style={{ flex: w.reports, backgroundColor: 'var(--warn)' }} />
                  </div>
                  <span className="text-[10px] font-num" style={{ color: 'var(--muted)' }}>
                    {w.week.slice(-3)}
                  </span>
                </div>
              );
            })}
          </div>
          <div className="flex flex-wrap gap-3 text-[11px]" style={{ color: 'var(--muted)' }}>
            <span className="flex items-center gap-1"><i className="w-2.5 h-2.5 rounded-sm inline-block" style={{ backgroundColor: 'var(--accent)' }} />{zh ? '草稿' : 'Drafts'}</span>
            <span className="flex items-center gap-1"><i className="w-2.5 h-2.5 rounded-sm inline-block" style={{ backgroundColor: 'var(--good)' }} />{zh ? '实验' : 'Experiments'}</span>
            <span className="flex items-center gap-1"><i className="w-2.5 h-2.5 rounded-sm inline-block" style={{ backgroundColor: 'var(--warn)' }} />{zh ? '报告' : 'Reports'}</span>
          </div>
        </SpotlightCard>
      </div>

      {/* Server housekeeping (admins) */}
      {isAdmin && (ops || workspace?.slug === 'skypath-ota') && (
        <SpotlightCard className="p-6 space-y-3">
          <h3 className="font-display text-base font-bold flex items-center gap-2">
            <HardDrive className="w-4 h-4" />
            {zh ? '服务器维护（管理员）' : 'Server housekeeping (Admin)'}
          </h3>
          {ops && (
            <>
              <div className="text-xs" style={{ color: 'var(--muted)' }}>
                {zh ? '定时任务' : 'Scheduled jobs'}: {ops.jobs.enabled ? (zh ? '已开启' : 'on') : zh ? '已关闭' : 'off'} ·{' '}
                {zh ? '业务时间' : 'business time'} {ops.jobs.business_time}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-xs">
                {Object.entries(ops.jobs.jobs as Record<string, any>).map(([name, j]) => (
                  <div key={name} className="rounded-lg border px-3 py-2" style={{ borderColor: 'var(--line)' }}>
                    <div className="font-semibold">{name}</div>
                    <div style={{ color: 'var(--muted)' }}>{j.last_run_at ? j.last_run_at.replace('T', ' ').slice(0, 16) : zh ? '尚未运行' : 'not run yet'}</div>
                    {j.last_error && (
                      <div className="flex items-start gap-1" style={{ color: 'var(--warn)' }}>
                        <AlertTriangle className="w-3 h-3 mt-0.5 shrink-0" />
                        {j.last_error}
                      </div>
                    )}
                  </div>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={makeBackup}
                  disabled={busy === 'backup'}
                  className="flex items-center gap-1.5 rounded-lg border px-3 py-1.5 font-semibold cursor-pointer disabled:opacity-50"
                  style={{ borderColor: 'var(--line)' }}
                >
                  <HardDrive className="w-3.5 h-3.5" />
                  {zh ? '立即备份数据库' : 'Back up the database now'}
                </button>
                <span style={{ color: 'var(--muted)' }}>
                  {ops.backups.length} {zh ? '份备份' : 'backups'}
                  {ops.backups[0] && ` · ${zh ? '最新' : 'newest'} ${ops.backups[0].file} (${ops.backups[0].size_kb} KB)`}
                </span>
              </div>
            </>
          )}
          {workspace?.slug === 'skypath-ota' && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <button
                type="button"
                onClick={resetDemo}
                disabled={busy === 'reset'}
                className="flex items-center gap-1.5 rounded-lg border px-3 py-1.5 font-semibold cursor-pointer disabled:opacity-50"
                style={{ borderColor: 'var(--line)' }}
              >
                <RotateCcw className="w-3.5 h-3.5" />
                {zh ? '恢复演示工作空间' : 'Restore the demo workspace'}
              </button>
              <span style={{ color: 'var(--muted)' }}>
                {zh ? '公开演示每晚也会自动恢复，访客上传的数据 2 小时后删除。' : 'The public demo is also restored every night; visitor uploads are removed after 2 hours.'}
              </span>
            </div>
          )}
        </SpotlightCard>
      )}
    </div>
  );
};
