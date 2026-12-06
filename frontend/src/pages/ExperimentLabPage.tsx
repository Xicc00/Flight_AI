import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertOctagon,
  Archive,
  CheckCircle2,
  Clock,
  Code2,
  FlaskConical,
  PlayCircle,
  RotateCcw,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import { apiFetch } from '../api/client';
import { ExportModal } from '../components/ExportModal';
import { AnimatedCounter, SpotlightCard } from '../components/MotionPrimitives';
import { useApp } from '../context/AppContext';
import { STATUS_LABEL_ZH } from '../i18n/translations';
import { fmtCurrency, fmtInt, fmtPct, fmtPval } from '../utils/format';

const ALL_STATUSES = [
  'Pending Approval',
  'Planned',
  'Running',
  'Finished',
  'Rolled Out',
  'Stopped',
  'Rejected',
];

export const ExperimentLabPage: React.FC = () => {
  const { workspace, dataVersion, bumpDataVersion, showToast, lang, switchDemoRole } = useApp();
  const [exps, setExps] = useState<any[]>([]);
  const [resetArmed, setResetArmed] = useState<boolean>(false);
  const [exportExpId, setExportExpId] = useState<number | null>(null);
  const [forms, setForms] = useState<Record<number, { cn: string; cb: string; vn: string; vb: string }>>({});

  const zh = lang === 'zh';
  const currency = workspace?.currency || 'USD';
  const canApprove = workspace?.role === 'approver' || workspace?.role === 'admin';
  const isAdmin = workspace?.role === 'admin';

  const loadExperiments = useCallback(async () => {
    try {
      const list = await apiFetch<any[]>('/api/experiments');
      setExps(list);
      const nextForms: Record<number, { cn: string; cb: string; vn: string; vb: string }> = {};
      list.forEach((e) => {
        nextForms[e.id] = {
          cn: e.control_attempts != null ? String(e.control_attempts) : '',
          cb: e.control_bookings != null ? String(e.control_bookings) : '',
          vn: e.variant_attempts != null ? String(e.variant_attempts) : '',
          vb: e.variant_bookings != null ? String(e.variant_bookings) : '',
        };
      });
      setForms(nextForms);
    } catch (e: any) {
      showToast(e.message || 'Failed to load experiments');
    }
  }, [showToast]);

  useEffect(() => {
    loadExperiments();
  }, [dataVersion, loadExperiments]);

  const handleStatusChange = async (id: number, status: string) => {
    try {
      await apiFetch(`/api/experiments/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      await loadExperiments();
      bumpDataVersion();
      showToast(zh ? '实验状态已保存' : 'Experiment status updated');
    } catch (e: any) {
      showToast(e.message || 'Failed to change status');
    }
  };

  const handleDecision = async (id: number, decision: 'approve' | 'reject') => {
    try {
      await apiFetch(`/api/experiments/${id}/approve`, {
        method: 'POST',
        body: JSON.stringify({ decision }),
      });
      await loadExperiments();
      bumpDataVersion();
      showToast(
        decision === 'approve'
          ? zh
            ? '已审批通过并进入 Planned 状态'
            : 'Approved and moved to Planned'
          : zh
          ? '已驳回该实验草案'
          : 'Experiment rejected'
      );
    } catch (e: any) {
      showToast(e.message || 'Approval action failed');
    }
  };

  const handleSaveResult = async (id: number, ev: React.FormEvent) => {
    ev.preventDefault();
    const f = forms[id];
    if (!f) return;
    const cn = parseInt(f.cn, 10) || 0;
    const cb = parseInt(f.cb, 10) || 0;
    const vn = parseInt(f.vn, 10) || 0;
    const vb = parseInt(f.vb, 10) || 0;
    if (cb > cn || vb > vn) {
      showToast(zh ? '出票数不能大于尝试总次数' : 'Bookings cannot exceed attempts');
      return;
    }
    try {
      await apiFetch(`/api/experiments/${id}/result`, {
        method: 'POST',
        body: JSON.stringify({
          control_attempts: cn,
          control_bookings: cb,
          variant_attempts: vn,
          variant_bookings: vb,
        }),
      });
      await loadExperiments();
      showToast(zh ? '实验结果已完成统计显著性与 SRM 检验并保存' : 'Experiment result & SRM check saved');
    } catch (e: any) {
      showToast(e.message || 'Failed to save result');
    }
  };

  const handleReset = async () => {
    if (!resetArmed) {
      setResetArmed(true);
      window.setTimeout(() => setResetArmed(false), 3200);
      return;
    }
    await apiFetch('/api/experiments/reset-demo', { method: 'POST' });
    setResetArmed(false);
    await loadExperiments();
    bumpDataVersion();
    showToast(zh ? '实验库已重置为示例条目 EXP-001' : 'Experiment log reset to EXP-001');
  };

  const pendingCount = exps.filter((e) => e.status === 'Pending Approval').length;
  const activeCount = exps.filter((e) => e.status === 'Planned' || e.status === 'Running').length;
  const finishedCount = exps.filter((e) => e.status === 'Finished' || e.status === 'Rolled Out').length;

  const tiles = [
    {
      label: zh ? '累计实验总数' : 'Total Logged Experiments',
      val: exps.length,
      grad: 'linear-gradient(135deg, #6366f1, #8b5cf6)',
      icon: <FlaskConical className="w-4 h-4" />,
    },
    {
      label: zh ? '待负责人审批' : 'Pending Lead Approval',
      val: pendingCount,
      grad: 'linear-gradient(135deg, #f59e0b, #ef4444)',
      icon: <Clock className="w-4 h-4" />,
    },
    {
      label: zh ? '已排期 / 运行中' : 'Planned & Running',
      val: activeCount,
      grad: 'linear-gradient(135deg, #06b6d4, #3b82f6)',
      icon: <PlayCircle className="w-4 h-4" />,
    },
    {
      label: zh ? '已结案经验库' : 'Concluded Knowledge Base',
      val: finishedCount,
      grad: 'linear-gradient(135deg, #10b981, #14b8a6)',
      icon: <Archive className="w-4 h-4" />,
    },
  ];

  return (
    <div className="space-y-6">
      {/* 4 Multi-Spectrum Summary Tiles */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        {tiles.map((ti, idx) => (
          <SpotlightCard key={ti.label} interactive delay={idx * 0.05} className="p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold" style={{ color: 'var(--muted)' }}>
                {ti.label}
              </span>
              <div className="w-8 h-8 rounded-xl flex items-center justify-center text-white shadow-md" style={{ background: ti.grad }}>
                {ti.icon}
              </div>
            </div>
            <div className="font-num text-2xl font-extrabold mt-2">
              <AnimatedCounter value={ti.val} />
            </div>
          </SpotlightCard>
        ))}
      </div>

      {/* RBAC Notice */}
      {pendingCount > 0 && !canApprove && (
        <div
          className="rounded-2xl border p-4 text-xs flex flex-wrap items-center justify-between gap-3"
          style={{ borderColor: 'var(--warn)', backgroundColor: 'var(--warn-soft)', color: 'var(--warn)' }}
        >
          <span className="font-medium">
            {zh
              ? `当前有 ${pendingCount} 项实验处于“待负责人审批”状态。切换为电商负责人 (approver) 即可一键签批。`
              : `${pendingCount} experiment(s) awaiting sign-off. Switch to E-Commerce Lead (approver) to review and approve.`}
          </span>
          <button
            type="button"
            onClick={() => switchDemoRole('approver')}
            className="btn-aurora rounded-xl px-3.5 py-1.5 font-bold cursor-pointer"
          >
            {zh ? '切换至电商负责人审批' : 'Switch to Approver Role'}
          </button>
        </div>
      )}

      {/* Main Experiment Lifecycle Registry */}
      <SpotlightCard delay={0.12} className="p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="text-xs font-bold uppercase tracking-wider text-gradient-brand">
              {zh ? '精益画布核心壁垒 · 专属历史实验学习库' : 'Lean Canvas Moat · Institutional Experiment Memory'}
            </span>
            <h2 className="font-display text-xl font-extrabold mt-0.5">
              {zh ? 'A/B 实验登记、冲突监测与统计显著性 / SRM 核算' : 'Experiment Registry, Conflict Guard & SRM Statistical Evaluator'}
            </h2>
          </div>

          {isAdmin && (
          <button
            type="button"
            onClick={handleReset}
            className="glass-card inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold cursor-pointer"
            style={{
              borderColor: resetArmed ? 'var(--bad)' : 'var(--line)',
              color: resetArmed ? 'var(--bad)' : 'var(--ink)',
            }}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            {resetArmed ? (zh ? '再次点击确认重置' : 'Click again to confirm reset') : zh ? '重置演示记录' : 'Reset log'}
          </button>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs sm:text-sm">
            <thead>
              <tr className="border-b text-xs uppercase" style={{ borderColor: 'var(--line)', color: 'var(--muted)' }}>
                <th className="py-2.5 text-left">ID / ICE</th>
                <th className="py-2.5 text-left">{zh ? '目标客群与实验改动' : 'Segment & Variant Change'}</th>
                <th className="py-2.5 text-left">{zh ? '生命周期状态' : 'Status & Governance'}</th>
                <th className="py-2.5 text-left">{zh ? '统计方案与导出' : 'Plan & SDK'}</th>
                <th className="py-2.5 text-left min-w-[320px]">{zh ? '实验结果核算 (含 SRM 失配告警)' : 'Statistical Verdict & SRM Check'}</th>
              </tr>
            </thead>
            <tbody>
              {exps.map((t) => {
                const r = t.result;
                const f = forms[t.id] || { cn: '', cb: '', vn: '', vb: '' };
                return (
                  <tr key={t.id} className="border-b last:border-0 align-top hover:bg-indigo-500/5 transition" style={{ borderColor: 'var(--line)' }}>
                    <td className="py-4">
                      <div className="font-num font-extrabold text-sm">{t.exp_code}</div>
                      <span
                        className="inline-block mt-1 rounded-md px-2 py-0.5 text-[10px] font-num font-bold text-white"
                        style={{ background: 'linear-gradient(135deg, #4f46e5, #06b6d4)' }}
                      >
                        ICE {t.ice?.score}/10
                      </span>
                      {t.is_demo && (
                        <div>
                          <span
                            className="inline-block mt-1 rounded-full px-2 py-0.5 text-[10px] font-bold whitespace-nowrap"
                            style={{ backgroundColor: 'var(--warn-soft)', color: 'var(--warn)' }}
                          >
                            {zh ? '示例记录' : 'Example entry'}
                          </span>
                        </div>
                      )}
                    </td>

                    <td className="py-4 max-w-md space-y-1.5">
                      <div className="font-bold text-xs uppercase tracking-wide text-cyan-400">
                        {t.pattern_label}
                      </div>
                      <div className="font-semibold leading-snug">{t.change_to_test}</div>
                      <div className="text-xs" style={{ color: 'var(--muted)' }}>
                        {t.approved_by_name
                          ? `${zh ? '审批人：' : 'Approved by '}${t.approved_by_name}`
                          : `${zh ? '提报人：' : 'Proposed by '}${t.created_by_name}`}
                      </div>
                      {t.conflicts && t.conflicts.length > 0 && (
                        <div
                          className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold"
                          style={{ backgroundColor: 'var(--warn-soft)', color: 'var(--warn)' }}
                        >
                          <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                          {t.conflicts[0].reason}
                        </div>
                      )}
                    </td>

                    <td className="py-4 space-y-2">
                      <select
                        aria-label={`Status of ${t.exp_code}`}
                        value={t.status}
                        disabled={!canApprove}
                        title={canApprove ? undefined : zh ? '只有负责人或管理员可以修改状态' : 'Only the E-Commerce Lead or an Admin can change the status'}
                        onChange={(e) => handleStatusChange(t.id, e.target.value)}
                        className="rounded-xl border px-3 py-1.5 text-xs font-bold cursor-pointer"
                        style={{ borderColor: 'var(--line)', backgroundColor: 'var(--surface-solid)' }}
                      >
                        {ALL_STATUSES.map((s) => (
                          <option key={s} value={s}>
                            {zh ? STATUS_LABEL_ZH[s] || s : s}
                          </option>
                        ))}
                      </select>

                      {t.status === 'Pending Approval' && canApprove && (
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleDecision(t.id, 'approve')}
                            className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold cursor-pointer text-white"
                            style={{ background: 'linear-gradient(135deg, #059669, #10b981)' }}
                          >
                            <CheckCircle2 className="w-3 h-3" /> {zh ? '批准' : 'Approve'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDecision(t.id, 'reject')}
                            className="inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-bold cursor-pointer text-rose-400 border-rose-400/50"
                          >
                            <XCircle className="w-3 h-3" /> {zh ? '驳回' : 'Reject'}
                          </button>
                        </div>
                      )}
                    </td>

                    <td className="py-4 space-y-1.5 whitespace-nowrap">
                      <div className="font-num text-xs font-semibold">
                        {fmtPct(t.relative_lift, 0)} lift · {fmtInt(t.per_group_sample)}/grp · {t.planned_weeks} wk
                      </div>
                      {t.est_monthly_revenue_at_stake > 0 && (
                        <div className="text-[11px] font-num text-amber-400">
                          GBV: {fmtCurrency(t.est_monthly_revenue_at_stake, currency)}/mo
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => setExportExpId(t.id)}
                        className="inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-[11px] font-bold cursor-pointer hover:border-[var(--accent)]"
                        style={{ borderColor: 'var(--line)', backgroundColor: 'var(--surface-2)' }}
                      >
                        <Code2 className="w-3.5 h-3.5 text-indigo-400" />
                        {zh ? '导出简报 / SDK' : 'Brief & SDK'}
                      </button>
                    </td>

                    <td className="py-4 space-y-2.5">
                      {r && (
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className="rounded-full px-2.5 py-0.5 text-xs font-bold whitespace-nowrap"
                              style={{
                                backgroundColor:
                                  r.verdict === 'Variant won'
                                    ? 'var(--good-soft)'
                                    : r.verdict === 'Variant lost'
                                    ? 'var(--bad-soft)'
                                    : 'var(--surface-2)',
                                color:
                                  r.verdict === 'Variant won'
                                    ? 'var(--good)'
                                    : r.verdict === 'Variant lost'
                                    ? 'var(--bad)'
                                    : 'var(--ink)',
                              }}
                            >
                              {r.verdict}
                            </span>

                            {r.srm?.srm_detected ? (
                              <span
                                className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold whitespace-nowrap"
                                style={{ backgroundColor: 'var(--bad-soft)', color: 'var(--bad)' }}
                              >
                                <AlertOctagon className="w-3 h-3" />
                                SRM Alert (p={r.srm.p_value.toFixed(4)})
                              </span>
                            ) : (
                              <span
                                className="rounded-full px-2.5 py-0.5 text-[10px] font-bold whitespace-nowrap"
                                style={{ backgroundColor: 'var(--good-soft)', color: 'var(--good)' }}
                              >
                                SRM OK ({fmtPct(r.srm?.observed_variant_share || 0.5, 1)})
                              </span>
                            )}
                          </div>

                          <div className="font-num text-xs" style={{ color: 'var(--muted)' }}>
                            {fmtPct(r.control_rate)} → {fmtPct(r.variant_rate)} ({r.relative_lift >= 0 ? '+' : ''}
                            {fmtPct(r.relative_lift, 1)}) · {fmtPval(r.p_value)}
                          </div>
                        </div>
                      )}

                      <form onSubmit={(ev) => handleSaveResult(t.id, ev)} className="grid grid-cols-2 sm:grid-cols-5 gap-1.5 items-end">
                        <label className="text-[10px] flex flex-col gap-0.5">
                          <span style={{ color: 'var(--muted)' }}>Ctrl N</span>
                          <input
                            type="number"
                            min={0}
                            value={f.cn}
                            onChange={(e) => setForms((p) => ({ ...p, [t.id]: { ...f, cn: e.target.value } }))}
                            className="rounded-lg border px-2 py-1 text-xs font-num"
                            style={{ borderColor: 'var(--line)', backgroundColor: 'var(--surface-solid)' }}
                          />
                        </label>
                        <label className="text-[10px] flex flex-col gap-0.5">
                          <span style={{ color: 'var(--muted)' }}>Ctrl Book</span>
                          <input
                            type="number"
                            min={0}
                            value={f.cb}
                            onChange={(e) => setForms((p) => ({ ...p, [t.id]: { ...f, cb: e.target.value } }))}
                            className="rounded-lg border px-2 py-1 text-xs font-num"
                            style={{ borderColor: 'var(--line)', backgroundColor: 'var(--surface-solid)' }}
                          />
                        </label>
                        <label className="text-[10px] flex flex-col gap-0.5">
                          <span style={{ color: 'var(--muted)' }}>Var N</span>
                          <input
                            type="number"
                            min={0}
                            value={f.vn}
                            onChange={(e) => setForms((p) => ({ ...p, [t.id]: { ...f, vn: e.target.value } }))}
                            className="rounded-lg border px-2 py-1 text-xs font-num"
                            style={{ borderColor: 'var(--line)', backgroundColor: 'var(--surface-solid)' }}
                          />
                        </label>
                        <label className="text-[10px] flex flex-col gap-0.5">
                          <span style={{ color: 'var(--muted)' }}>Var Book</span>
                          <input
                            type="number"
                            min={0}
                            value={f.vb}
                            onChange={(e) => setForms((p) => ({ ...p, [t.id]: { ...f, vb: e.target.value } }))}
                            className="rounded-lg border px-2 py-1 text-xs font-num"
                            style={{ borderColor: 'var(--line)', backgroundColor: 'var(--surface-solid)' }}
                          />
                        </label>
                        <button
                          type="submit"
                          disabled={!canApprove}
                          className="rounded-lg border py-1 px-2 text-xs font-bold cursor-pointer hover:border-[var(--accent)]"
                          style={{ borderColor: 'var(--line)', backgroundColor: 'var(--surface-2)' }}
                        >
                          {zh ? '核算保存' : 'Save'}
                        </button>
                      </form>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </SpotlightCard>

      <ExportModal expId={exportExpId} onClose={() => setExportExpId(null)} />
    </div>
  );
};
