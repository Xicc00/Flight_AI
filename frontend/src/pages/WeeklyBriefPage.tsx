import React, { useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Bot,
  CheckCircle2,
  Copy,
  Cpu,
  FileText,
  Layers,
  Printer,
  Send,
  ShieldAlert,
  Sparkles,
  Target,
  TrendingUp,
} from 'lucide-react';
import { apiFetch, openAuthedHtml } from '../api/client';
import {
  AnimatedCounter,
  ConversionGapVisual,
  RadialGauge,
  SpotlightCard,
} from '../components/MotionPrimitives';
import { useApp } from '../context/AppContext';
import { fmtCurrency, fmtInt, fmtPct, fmtPts, fmtPval } from '../utils/format';

export const WeeklyBriefPage: React.FC<{
  initialPatternKey?: string | null;
  onClearInitialPattern?: () => void;
}> = ({ initialPatternKey, onClearInitialPattern }) => {
  const { workspace, dataVersion, lang, t, showToast, setActiveTab, setUploadModalOpen, user } = useApp();
  const [overview, setOverview] = useState<any>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [selectedPatternKey, setSelectedPatternKey] = useState<string | null>(initialPatternKey || null);

  const [aiBrief, setAiBrief] = useState<any>(null);
  const [agentTrace, setAgentTrace] = useState<string>('');
  const [agentBusy, setAgentBusy] = useState<boolean>(false);

  const [approverName, setApproverName] = useState<string>('');
  const [approveChecked, setApproveChecked] = useState<boolean>(false);
  const [approveBusy, setApproveBusy] = useState<boolean>(false);
  const [loggedExpCode, setLoggedExpCode] = useState<string | null>(null);

  const zh = lang === 'zh';
  const canApprove = workspace?.role === 'approver' || workspace?.role === 'admin';

  useEffect(() => {
    if (user && workspace && (workspace.role === 'approver' || workspace.role === 'admin')) {
      setApproverName(`${user.full_name} (${user.title})`);
    } else {
      setApproverName('');
    }
  }, [user, workspace]);

  useEffect(() => {
    if (initialPatternKey) {
      setSelectedPatternKey(initialPatternKey);
      if (onClearInitialPattern) onClearInitialPattern();
    }
  }, [initialPatternKey, onClearInitialPattern]);

  const fetchOverview = useCallback(
    async (patKey?: string | null) => {
      setLoading(true);
      try {
        const q = patKey ? `?pattern_key=${encodeURIComponent(patKey)}` : '';
        const res = await apiFetch(`/api/analytics/overview${q}`);
        setOverview(res);
        setAiBrief(null);
        setLoggedExpCode(null);
        setApproveChecked(false);
      } catch (e: any) {
        showToast(e.message || 'Failed to load weekly overview');
      } finally {
        setLoading(false);
      }
    },
    [showToast]
  );

  useEffect(() => {
    fetchOverview(selectedPatternKey);
  }, [dataVersion, selectedPatternKey, fetchOverview]);

  const handleRunAgent = async () => {
    if (agentBusy) return;
    setAgentBusy(true);
    setAgentTrace(zh ? '▶ 正在启动 AI 规划 Agent 并挂载统计工具集…\n' : '▶ Agent started · mounting deterministic statistical tools…\n');
    try {
      const res = await apiFetch('/api/agent/draft-brief', {
        method: 'POST',
        body: JSON.stringify({ language: lang }),
      });
      setAgentTrace(res.trace || '');
      if (res.segment?.key && res.segment.key !== overview?.selected_pattern?.key) {
        const refreshed = await apiFetch(`/api/analytics/overview?pattern_key=${encodeURIComponent(res.segment.key)}`);
        setOverview(refreshed);
      }
      setAiBrief(res.brief);
      setLoggedExpCode(null);
      setApproveChecked(false);
      showToast(
        res.mode === 'live_llm'
          ? zh
            ? `AI Agent (${res.provider}) 已完成调研与方案起草`
            : `Live AI Agent (${res.provider}) drafted this week's brief`
          : res.ai_limited
          ? zh
            ? `已达到大模型使用上限，本次用规则生成草案（未使用 AI）。${res.llm_error || ''}`
            : `AI usage limit reached — rule-based draft (no AI used). ${res.llm_error || ''}`
          : res.llm_error
          ? zh
            ? '大模型调用失败，已改用规则生成草案（未使用 AI）'
            : 'LLM call failed — showing a rule-based draft (no AI used)'
          : zh
          ? '未配置大模型 API key：已用规则生成草案（未使用 AI）'
          : 'No LLM API key set — rule-based draft (no AI used)'
      );
    } catch (e: any) {
      setAgentTrace((prev) => `${prev}\n✖ Stopped: ${e.message}`);
      showToast(e.message || 'Agent failed');
    } finally {
      setAgentBusy(false);
    }
  };

  const activeBrief = aiBrief || overview?.brief;
  const seg = overview?.selected_pattern;
  const currency = overview?.currency || workspace?.currency || 'USD';

  const handleCopyBrief = () => {
    if (!activeBrief || !seg) return;
    const fe = activeBrief.feasibility;
    const text = [
      `EXPERIMENT BRIEF — ${new Date().toISOString().slice(0, 10)} (${workspace?.name})`,
      `Pattern: ${activeBrief.pattern_statement}`,
      `Why: ${activeBrief.why_this_pattern}`,
      `Hypothesis: ${activeBrief.hypothesis}`,
      `Change to test: ${activeBrief.change_to_test}`,
      `Control: ${activeBrief.control}`,
      `Target filter: ${activeBrief.target_filter}`,
      `Primary metric: ${activeBrief.primary_metric}`,
      `Guardrails: ${(activeBrief.guardrail_metrics || []).join('; ')}`,
      `Sample needed: ${fmtInt(fe.per_group)} per group for a ${fmtPct(activeBrief.relative_lift, 0)} relative lift (${fmtPct(seg.rate)} -> ${fmtPct(fe.target_rate)}), alpha 0.05, power 0.80`,
      `Planned duration: ${fe.weeks} weeks (~${fmtInt(fe.weekly_attempts)} target attempts/week)`,
      `ICE Priority Score: ${activeBrief.ice?.score}/10`,
      `Est. Monthly GBV at Stake: ${fmtCurrency(seg.monthly_gbv_at_stake, currency)}`,
      `Decision rule: ${activeBrief.decision_rule}`,
      `Risks: ${(activeBrief.risks || []).join('; ')}`,
    ].join('\n');
    navigator.clipboard.writeText(text).then(() => {
      showToast(zh ? '实验简报已复制到剪贴板' : 'Brief copied to clipboard');
    });
  };

  const handleCreateExperiment = async (approveImmediately: boolean) => {
    if (!activeBrief || !seg || approveBusy) return;
    setApproveBusy(true);
    try {
      const created = await apiFetch('/api/experiments', {
        method: 'POST',
        body: JSON.stringify({
          pattern_key: seg.key,
          pattern_label: seg.label,
          pattern_statement: activeBrief.pattern_statement,
          why_this_pattern: activeBrief.why_this_pattern,
          hypothesis: activeBrief.hypothesis,
          change_to_test: activeBrief.change_to_test,
          control_desc: activeBrief.control,
          target_filter: activeBrief.target_filter,
          primary_metric: activeBrief.primary_metric,
          guardrail_metrics: activeBrief.guardrail_metrics || [],
          decision_rule: activeBrief.decision_rule,
          risks: activeBrief.risks || [],
          manager_question: activeBrief.manager_question,
          source: activeBrief.source || 'rules',
          relative_lift: activeBrief.relative_lift,
          // Links the experiment to the agent draft it came from (Pilot Metrics measures adoption).
          // ICE is scored on the server from the evidence, so it is not sent.
          agent_run_id: activeBrief.run_id ?? null,
          approve_immediately: approveImmediately,
          approver_name: approveImmediately ? approverName.trim() : undefined,
        }),
      });
      setLoggedExpCode(created.exp_code);
      showToast(
        approveImmediately
          ? zh
            ? `${created.exp_code} 已批准并写入实验库`
            : `${created.exp_code} approved and added to Experiment Lab`
          : zh
          ? `${created.exp_code} 已提交至负责人待审批队列`
          : `${created.exp_code} submitted to E-Commerce Lead approval queue`
      );
    } catch (e: any) {
      showToast(e.message || 'Failed to save experiment');
    } finally {
      setApproveBusy(false);
    }
  };

  if (loading && !overview) {
    return (
      <div className="py-20 flex flex-col items-center justify-center gap-3 text-sm" style={{ color: 'var(--muted)' }}>
        <div className="w-8 h-8 rounded-full border-2 border-[var(--accent)] border-t-transparent animate-spin" />
        <span>{zh ? '正在运行全链路漏斗诊断与随机森林评分…' : 'Computing funnel diagnostics & TreeSHAP attributions…'}</span>
      </div>
    );
  }

  if (!overview?.has_dataset) {
    return (
      <SpotlightCard className="p-10 text-center space-y-4">
        <h2 className="font-display text-2xl font-extrabold">
          {zh ? '当前工作空间尚未导入预订导出数据' : 'No booking funnel export loaded yet'}
        </h2>
        <p className="text-sm max-w-xl mx-auto" style={{ color: 'var(--muted)' }}>
          {zh
            ? '上传旅行社预订尝试 CSV 文件（或一键加载内置英国航空 50,000 条样本）即可自动执行 5 步转化诊断。'
            : 'Upload a CSV booking export or load the built-in 50,000-attempt British Airways sample to run the 5-step pipeline.'}
        </p>
        <button
          type="button"
          onClick={() => setUploadModalOpen(true)}
          className="btn-aurora rounded-xl px-5 py-2.5 text-sm font-bold cursor-pointer"
        >
          {t('uploadCsv')}
        </button>
      </SpotlightCard>
    );
  }

  const stepTitleZh: Record<number, string> = {
    1: '数据体检',
    2: '客群对比',
    3: '模型排序',
    4: '实验草案',
    5: '负责人审批',
  };
  const pipeline = (overview.pipeline || []).map((p: any) => {
    const base = zh ? { ...p, title: stepTitleZh[p.step] || p.title } : p;
    if (p.step === 4 && aiBrief) {
      const live = aiBrief.source === 'ai';
      return {
        ...base,
        value: live
          ? zh
            ? 'AI Agent 已起草'
            : 'Drafted by AI agent'
          : zh
          ? '规则草案（未使用 AI）'
          : 'Rule-based draft (no AI)',
        detail: zh ? '数字经代码复算校验' : 'Numbers verified by code',
        state: live ? 'ai' : base.state,
      };
    }
    if (p.step === 5 && loggedExpCode) {
      return {
        ...base,
        value: zh ? `已登记 (${loggedExpCode})` : `Logged (${loggedExpCode})`,
        detail: zh ? '已同步至实验生命周期库' : 'Saved in Experiment Lab',
        state: 'done',
      };
    }
    return base;
  });

  if (overview.blocked) {
    return (
      <div className="space-y-4">
        <SpotlightCard className="p-6 space-y-3 border-[var(--bad)]/50">
          <div className="flex items-center gap-2 font-bold text-base text-[var(--bad)]">
            <AlertTriangle className="w-5 h-5" />
            {zh ? '当前导出文件未通过步骤 1 数据契约校验 (Blocked)' : 'The export did not pass Step 1 Data Check (Blocked)'}
          </div>
          <p className="text-sm" style={{ color: 'var(--muted)' }}>
            {zh
              ? '请前往“1 · 数据体检与字段中心”查看缺失字段详情，或使用“上传 / 映射 CSV”重新映射列名。'
              : 'Open "1 · Data & Schema Hub" to see which required columns are missing, or re-upload using the Smart Column Mapper.'}
          </p>
          <div className="flex gap-2.5">
            <button
              type="button"
              onClick={() => setActiveTab('check')}
              className="glass-card rounded-xl px-4 py-2 text-xs font-bold cursor-pointer"
            >
              {zh ? '查看数据体检详情' : 'Open Step 1 · Data Check'}
            </button>
            <button
              type="button"
              onClick={() => setUploadModalOpen(true)}
              className="btn-aurora rounded-xl px-4 py-2 text-xs font-bold cursor-pointer"
            >
              {t('uploadCsv')}
            </button>
          </div>
        </SpotlightCard>
      </div>
    );
  }

  const ds = overview.dataset;
  const modelCheck = overview.model_check;
  const scCheck = overview.same_country_check;
  const crossDevice = overview.cross_device_stats;
  const conflicts: any[] = overview.conflicts || [];

  const kpiCards = [
    {
      label: t('kpiUsable'),
      icon: <Activity className="w-4 h-4" />,
      color: 'var(--muted)',
      grad: 'var(--muted)',
      num: ds.usable_rows,
      fmt: (v: number) => fmtInt(v),
      sub: zh ? `总原始行 ${fmtInt(ds.total_rows)} · 约 ${ds.weeks_covered} 周` : `of ${fmtInt(ds.total_rows)} raw · ~${ds.weeks_covered} wks`,
    },
    {
      label: t('kpiOverallRate'),
      icon: <Target className="w-4 h-4" />,
      color: 'var(--good)',
      grad: 'var(--good)',
      num: ds.booking_rate,
      fmt: (v: number) => fmtPct(v),
      sub: `${fmtInt(ds.bookings)} ${zh ? '笔已完成出票' : 'completed bookings'}`,
    },
    {
      label: t('kpiClearGaps'),
      icon: <Layers className="w-4 h-4" />,
      color: 'var(--accent)',
      grad: 'var(--accent)',
      num: overview.total_clear_gaps,
      fmt: (v: number) => fmtInt(v),
      sub: zh ? `最小样本阈值 ≥ ${fmtInt(ds.min_n)}` : `groups ≥ ${fmtInt(ds.min_n)} attempts`,
    },
    // Without booking values in the export, money would rest on an assumed price per booking,
    // so the card shows bookings (a fact from the data) and gives the money only as an estimate.
    seg && seg.aov_source === 'assumption'
      ? {
          label: zh ? '每月可多出的预订（若差距消除）' : 'Bookings at stake per month (if the gap closed)',
          icon: <TrendingUp className="w-4 h-4" />,
          color: 'var(--warn)',
          grad: 'var(--warn)',
          num: seg.effective_aov ? seg.monthly_gbv_at_stake / seg.effective_aov : 0,
          fmt: (v: number) => fmtInt(v),
          sub: zh
            ? `≈ ${fmtCurrency(seg.monthly_gbv_at_stake, currency)}，按假设每单 ${fmtCurrency(seg.effective_aov, currency)} 估算`
            : `≈ ${fmtCurrency(seg.monthly_gbv_at_stake, currency)} if a booking is worth ${fmtCurrency(seg.effective_aov, currency)} (assumed)`,
        }
      : {
          label: t('kpiMonthlyAtStake'),
          icon: <TrendingUp className="w-4 h-4" />,
          color: 'var(--warn)',
          grad: 'var(--warn)',
          num: seg?.monthly_gbv_at_stake || 0,
          fmt: (v: number) => fmtCurrency(v, currency),
          sub: seg
            ? zh
              ? `毛利约 ${fmtCurrency(seg.monthly_margin_at_stake, currency)}/月`
              : `~${fmtCurrency(seg.monthly_margin_at_stake, currency)}/mo gross margin`
            : '—',
        },
  ];

  const stepNavMap: Record<number, 'check' | 'compare' | 'model' | 'week' | 'lab'> = { 1: 'check', 2: 'compare', 3: 'model', 4: 'week', 5: 'lab' };
  const otherGaps: any[] = (overview.candidates || []).slice(0, 6);
  const scrollTo = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  const gapPoints = seg ? Math.abs(100 * (seg.diff || 0)).toFixed(1) : '0';

  return (
    <div className="space-y-5">
      {/* Route strip: the five steps of the week as one line, like a flight route. The step waiting on someone is yellow. */}
      <SpotlightCard className="px-5 py-4">
        <ol className="grid grid-cols-2 sm:grid-cols-5 gap-x-2 gap-y-4">
          {pipeline.map((s: any, idx: number) => {
            const waiting = s.state !== 'done' && s.state !== 'ai' && s.state !== 'block';
            const markerBg = s.state === 'block' ? 'var(--bad)' : waiting ? 'var(--signal)' : s.state === 'ai' ? 'var(--accent)' : 'var(--surface-2)';
            const markerInk = s.state === 'block' ? '#ffffff' : waiting ? 'var(--signal-ink)' : s.state === 'ai' ? 'var(--accent-ink)' : 'var(--ink)';
            return (
              <li key={s.step} className="min-w-0">
                <button
                  type="button"
                  onClick={() => setActiveTab(stepNavMap[s.step] || 'week')}
                  className="group w-full text-left cursor-pointer"
                >
                  <div className="flex items-center gap-2">
                    <span
                      className="w-6 h-6 rounded-full flex items-center justify-center shrink-0 text-[11px] font-bold border transition-transform duration-200 group-hover:scale-110"
                      style={{ backgroundColor: markerBg, color: markerInk, borderColor: s.state === 'done' ? 'var(--line-strong)' : markerBg }}
                    >
                      {s.state === 'done' ? <CheckCircle2 className="w-3.5 h-3.5" /> : s.step}
                    </span>
                    {idx < pipeline.length - 1 && <span className="hidden sm:block h-px flex-1" style={{ backgroundColor: 'var(--line-strong)' }} />}
                  </div>
                  <div className="mt-2 pr-3">
                    <div className="text-[11.5px] font-medium" style={{ color: 'var(--muted)' }}>
                      {s.step} · {s.title}
                    </div>
                    <div className="text-sm font-semibold truncate group-hover:underline underline-offset-2">{s.value}</div>
                    <div className="text-xs truncate" style={{ color: 'var(--muted)' }}>
                      {s.detail}
                    </div>
                  </div>
                </button>
              </li>
            );
          })}
        </ol>
      </SpotlightCard>

      {seg && activeBrief ? (
        <>
          {/* Headline: this week's finding in one sentence, what it is worth, and where to go next */}
          <SpotlightCard delay={0.06} className="p-6 sm:p-7">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-10 items-center">
              <div className="lg:col-span-7 space-y-4">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="rounded-md px-2 py-0.5 font-semibold" style={{ backgroundColor: 'var(--signal)', color: 'var(--signal-ink)' }}>
                    {zh ? '本周选定的缺口' : "This week's pick"}
                  </span>
                  <span className="rounded-md border px-2 py-0.5 font-medium" style={{ borderColor: 'var(--line)', color: 'var(--muted)' }}>
                    {seg.lever_label}
                  </span>
                </div>
                <h2 className="font-display text-2xl sm:text-[28px] font-bold leading-[1.25]">
                  {zh ? (
                    <>
                      {seg.label}：只有 <span className="font-num" style={{ color: 'var(--bad)' }}>{fmtPct(seg.rate)}</span> 的预订尝试最终出票，比{' '}
                      {seg.cmp.label}（<span className="font-num">{fmtPct(seg.cmp.rate)}</span>）低 <span className="font-num">{gapPoints}</span> 个百分点。
                    </>
                  ) : (
                    <>
                      {seg.label}: only <span className="font-num" style={{ color: 'var(--bad)' }}>{fmtPct(seg.rate)}</span> of booking attempts
                      end in a booking — <span className="font-num">{gapPoints}</span> points below {seg.cmp.label} (
                      <span className="font-num">{fmtPct(seg.cmp.rate)}</span>).
                    </>
                  )}
                </h2>
                <dl className="grid grid-cols-3 gap-4 pt-4 border-t" style={{ borderColor: 'var(--line)' }}>
                  <div>
                    <dt className="text-xs" style={{ color: 'var(--muted)' }}>{t('bookingsAtStake')}</dt>
                    <dd className="font-num text-xl sm:text-2xl font-bold mt-0.5">
                      ≈ <AnimatedCounter value={seg.at_stake || 0} />
                    </dd>
                    <dd className="text-[11.5px]" style={{ color: 'var(--muted)' }}>
                      {zh ? `约 ${ds.weeks_covered} 周的导出数据内` : `in the ~${ds.weeks_covered}-week export`}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs" style={{ color: 'var(--muted)' }}>{zh ? '每月潜在交易额' : 'Booking value at stake'}</dt>
                    <dd className="font-num text-xl sm:text-2xl font-bold mt-0.5">
                      <AnimatedCounter value={seg.monthly_gbv_at_stake || 0} formatter={(v: number) => fmtCurrency(v, currency)} />
                    </dd>
                    <dd className="text-[11.5px]" style={{ color: 'var(--muted)' }}>
                      {seg.aov_source === 'assumption'
                        ? zh
                          ? `每月，按每单 ${fmtCurrency(seg.effective_aov, currency)} 估算`
                          : `a month, at ${fmtCurrency(seg.effective_aov, currency)} a booking (estimate)`
                        : zh
                        ? '每月，按实际订单金额'
                        : 'a month, from real booking values'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs" style={{ color: 'var(--muted)' }}>{zh ? '是否可靠' : 'How sure'}</dt>
                    <dd className="font-num text-xl sm:text-2xl font-bold mt-0.5">{fmtPval(seg.p)}</dd>
                    <dd className="text-[11.5px]" style={{ color: 'var(--muted)' }}>
                      {zh ? `${fmtInt(seg.n)} 次尝试 vs ${fmtInt(seg.cmp.n)} 次` : `${fmtInt(seg.n)} vs ${fmtInt(seg.cmp.n)} attempts`}
                    </dd>
                  </div>
                </dl>
                <div className="no-print flex flex-wrap gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => scrollTo('experiment-brief')}
                    className="btn-aurora inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold cursor-pointer"
                  >
                    {zh ? '查看要做的实验' : 'See the experiment to run'}
                    <ArrowRight className="w-4 h-4" />
                  </button>
                  {otherGaps.length > 1 && (
                    <button
                      type="button"
                      onClick={() => scrollTo('other-gaps')}
                      className="glass-card inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold cursor-pointer"
                    >
                      {zh ? `另外 ${otherGaps.length - 1} 个缺口` : `${otherGaps.length - 1} other gaps`}
                    </button>
                  )}
                </div>
              </div>
              <div className="lg:col-span-5">
                <ConversionGapVisual
                  targetLabel={seg.label}
                  targetRate={seg.rate}
                  cmpLabel={seg.cmp.label}
                  cmpRate={seg.cmp.rate}
                  sameCountryRate={scCheck?.cmp_rate_same_countries}
                  zh={zh}
                />
              </div>
            </div>
          </SpotlightCard>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* LEFT: the evidence, then the other gaps to choose from */}
          <div className="lg:col-span-5 space-y-5">
          <SpotlightCard delay={0.12} className="p-5 sm:p-6 space-y-5">
            <div>
              <div className="text-xs font-medium" style={{ color: 'var(--muted)' }}>{t('patternEyebrow')}</div>
              <h3 className="font-display text-lg font-bold mt-0.5">{zh ? '这个缺口站得住吗？' : 'Is the gap real?'}</h3>
            </div>

            <dl className="grid grid-cols-2 gap-x-5 gap-y-3 text-xs">
              <div>
                <dt style={{ color: 'var(--muted)' }}>{t('attemptsBookings')}</dt>
                <dd className="font-num font-semibold text-sm mt-0.5">
                  {fmtInt(seg.n)} · {fmtInt(seg.b)}
                </dd>
              </div>
              <div>
                <dt style={{ color: 'var(--muted)' }}>{t('ci95Range')}</dt>
                <dd className="font-num font-semibold text-sm mt-0.5">
                  {fmtPct(seg.ci[0])} – {fmtPct(seg.ci[1])}
                </dd>
              </div>
              <div>
                <dt style={{ color: 'var(--muted)' }}>{t('comparedWith')}</dt>
                <dd className="font-num text-sm mt-0.5 flex items-center gap-1.5 flex-wrap">
                  <span>
                    {fmtInt(seg.cmp.n)} · {fmtPct(seg.cmp.rate)}
                  </span>
                  {seg.cmp.likeForLike && (
                    <span className="rounded-md border px-1.5 py-0.5 text-[10.5px] font-sans font-semibold" style={{ borderColor: 'var(--line)', color: 'var(--muted)' }}>
                      {t('likeForLike')}
                    </span>
                  )}
                </dd>
              </div>
              <div>
                <dt style={{ color: 'var(--muted)' }}>{t('difference')}</dt>
                <dd className="font-num font-semibold text-sm mt-0.5" style={{ color: 'var(--bad)' }}>
                  {fmtPts(seg.diff)} · {fmtPval(seg.p)}
                </dd>
              </div>
            </dl>

            {/* Checks: one list, each check one row */}
            <div className="border-t divide-y" style={{ borderColor: 'var(--line)' }}>
              {scCheck && (
                <div className="py-3.5 flex gap-3 text-xs" style={{ borderColor: 'var(--line)' }}>
                  {scCheck.gap_widens ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" style={{ color: 'var(--good)' }} />
                  ) : (
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" style={{ color: 'var(--warn)' }} />
                  )}
                  <div className="space-y-1">
                    <div className="font-semibold text-[13px]">{t('sameCountryTitle')}</div>
                    <p className="leading-relaxed" style={{ color: 'var(--muted)' }}>
                      {zh ? (
                        <>
                          如果对照组（{scCheck.compared_with}）旅客的国家构成和当前客群完全一样，其预订率是{' '}
                          <strong className="font-num" style={{ color: 'var(--ink)' }}>{fmtPct(scCheck.cmp_rate_same_countries)}</strong>，当前组是{' '}
                          <strong className="font-num" style={{ color: 'var(--ink)' }}>{fmtPct(scCheck.group_rate)}</strong>。
                          {scCheck.gap_widens ? <strong style={{ color: 'var(--ink)' }}> 差距反而更大：不是客源国造成的。</strong> : ' 部分差距可由客源国分布解释。'}
                        </>
                      ) : (
                        <>
                          If {scCheck.compared_with} travelers came from exactly the same countries as this group, they would book{' '}
                          <strong className="font-num" style={{ color: 'var(--ink)' }}>{fmtPct(scCheck.cmp_rate_same_countries)}</strong> of the time vs.{' '}
                          <strong className="font-num" style={{ color: 'var(--ink)' }}>{fmtPct(scCheck.group_rate)}</strong>.{' '}
                          {scCheck.gap_widens ? <strong style={{ color: 'var(--ink)' }}>The gap widens — traveler origin does not explain it.</strong> : 'Partly explained by traveler origin mix.'}
                        </>
                      )}
                    </p>
                  </div>
                </div>
              )}

              {modelCheck && (
                <div className="py-3.5 flex gap-3 text-xs" style={{ borderColor: 'var(--line)' }}>
                  <Cpu className="w-4 h-4 shrink-0 mt-0.5" style={{ color: 'var(--muted)' }} />
                  <div className="flex-1 min-w-0 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[13px]">{t('modelCheckTitle')}</span>
                      <span className="font-num text-[11px] shrink-0" style={{ color: 'var(--muted)' }}>
                        {zh ? '模型前 20% 占比' : 'Top-20% share'} {fmtPct(modelCheck.share_in_top_fifth, 0)}
                      </span>
                    </div>
                    {(modelCheck.drivers || []).slice(0, 3).map((d: any) => {
                      const pos = d.effect > 0;
                      const barW = Math.min(100, Math.abs(d.effect) * 900);
                      return (
                        <div key={d.feature} className="space-y-0.5">
                          <div className="flex justify-between text-[11.5px]">
                            <span>{d.label}</span>
                            <span className="font-num font-semibold" style={{ color: pos ? 'var(--good)' : 'var(--bad)' }}>
                              {pos ? '+' : '−'}
                              {Math.abs(d.effect).toFixed(3)}
                            </span>
                          </div>
                          <div className="h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--paper)' }}>
                            <motion.div
                              className="h-full rounded-full"
                              style={{ background: pos ? 'var(--good)' : 'var(--bad)' }}
                              initial={{ width: 0 }}
                              animate={{ width: `${barW}%` }}
                              transition={{ duration: 0.6 }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {crossDevice && (
                <div className="py-3.5 flex gap-3 text-xs" style={{ borderColor: 'var(--line)' }}>
                  <Activity className="w-4 h-4 shrink-0 mt-0.5" style={{ color: 'var(--muted)' }} />
                  <div className="space-y-1">
                    <div className="font-semibold text-[13px]">{t('crossDeviceTitle')}</div>
                    <p className="leading-relaxed" style={{ color: 'var(--muted)' }}>
                      {zh
                        ? `基于 visitor_id 跨端追踪：${fmtInt(crossDevice.tracked_mobile_visitors)} 名移动端访客中有 ${fmtInt(crossDevice.switched_to_web_bookings)} 人 (${fmtPct(crossDevice.cross_device_switch_rate)}) 随后在桌面端完成购票。`
                        : `${fmtInt(crossDevice.switched_to_web_bookings)} of ${fmtInt(crossDevice.tracked_mobile_visitors)} mobile visitors (${fmtPct(crossDevice.cross_device_switch_rate)}) later completed checkout on desktop.`}
                      {crossDevice.simulated &&
                        (zh
                          ? '（模拟数据：这个比例是生成代码设定的，不是真实发现）'
                          : ' (SIMULATED data: this share is set by the data generator, not a real finding.)')}
                    </p>
                  </div>
                </div>
              )}
            </div>

            {/* Verify it yourself */}
            <div className="text-xs space-y-1.5">
              <div className="font-semibold">{t('verifyYourself')}</div>
              <code className="block font-mono text-[11.5px] leading-relaxed rounded-lg px-3 py-2.5 whitespace-pre-wrap" style={{ backgroundColor: 'var(--surface-2)' }}>
                {seg.verify}
              </code>
            </div>
          </SpotlightCard>

          {/* Other clear gaps: a compact list to switch the brief to another group */}
          <SpotlightCard delay={0.16} className="p-5 sm:p-6">
            <div id="other-gaps" className="scroll-mt-24 flex items-baseline justify-between gap-2">
              <h3 className="font-display text-base font-bold">{t('otherClearGaps')}</h3>
              <span className="text-xs" style={{ color: 'var(--muted)' }}>{zh ? '可挽回订单' : 'at stake'}</span>
            </div>
            <ul className="mt-2 divide-y" style={{ borderColor: 'var(--line)' }}>
              {otherGaps.map((c: any) => {
                const isSel = c.key === seg.key;
                return (
                  <li
                    key={c.key}
                    className="py-2.5 flex items-center gap-3"
                    style={{ borderColor: 'var(--line)', boxShadow: isSel ? 'inset 3px 0 0 var(--signal)' : 'none', paddingLeft: isSel ? 10 : 0 }}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold text-[13px] truncate">{c.label}</div>
                      <div className="font-num text-[11.5px] truncate" style={{ color: 'var(--muted)' }}>
                        <span style={{ color: 'var(--bad)' }}>{fmtPct(c.rate)}</span> vs {fmtPct(c.cmp.rate)} · {c.lever_label}
                      </div>
                    </div>
                    <div className="font-num text-[13px] font-semibold shrink-0">≈{fmtInt(c.at_stake)}</div>
                    {isSel ? (
                      <span className="rounded-lg px-2.5 py-1 text-[11px] font-semibold shrink-0" style={{ backgroundColor: 'var(--signal)', color: 'var(--signal-ink)' }}>
                        {t('selected')}
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setSelectedPatternKey(c.key)}
                        className="rounded-lg border px-2.5 py-1 text-[11px] font-semibold shrink-0 cursor-pointer hover:border-[var(--ink)] transition"
                        style={{ borderColor: 'var(--line)', backgroundColor: 'var(--surface-solid)' }}
                      >
                        {t('useThis')}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </SpotlightCard>
          </div>

          {/* RIGHT CARD: Experiment Brief, AI Agent & Governance */}
          <SpotlightCard delay={0.2} className="lg:col-span-7 p-5 sm:p-6 space-y-5">
            <div id="experiment-brief" className="scroll-mt-24" />
            <div className="flex flex-wrap items-center justify-between gap-4 border-b pb-4" style={{ borderColor: 'var(--line)' }}>
              <div>
                <div className="text-xs font-medium" style={{ color: 'var(--muted)' }}>
                  {t('briefEyebrow')}
                </div>
                <h2 className="font-display text-xl sm:text-2xl font-extrabold mt-0.5">{t('briefTitle')}</h2>
                <div className="mt-2">
                  {activeBrief.source === 'ai' ? (
                    <span
                      className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold"
                      style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      {activeBrief.agent_mode === 'live_llm' ? t('badgeAiLive') : t('badgeAiBuiltin')}
                    </span>
                  ) : (
                    <span
                      className="inline-block rounded-full px-3 py-1 text-xs font-semibold"
                      style={{ backgroundColor: 'var(--surface-2)', color: 'var(--muted)' }}
                    >
                      {t('badgeRules')}
                    </span>
                  )}
                </div>
              </div>

              {/* Animated SVG Radial ICE Gauge */}
              {activeBrief.ice && (
                <RadialGauge
                  value={activeBrief.ice.score}
                  max={10}
                  label={zh ? 'ICE 优先级' : 'ICE score'}
                  sub={zh ? '影响 × 把握 × 难易，满分 10' : 'Impact, confidence, ease (out of 10)'}
                  displayText={`${activeBrief.ice.score}`}
                  gradientId="briefIceGauge"
                />
              )}
            </div>

            {/* Active Traffic Conflict Warning */}
            {conflicts.length > 0 && (
              <div
                className="rounded-xl border p-3.5 text-xs flex items-start gap-2.5"
                style={{ borderColor: 'var(--warn)', backgroundColor: 'var(--warn-soft)', color: 'var(--warn)' }}
              >
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold">
                    {zh ? '流量分层冲突告警 (Traffic Allocation Overlap)' : 'Active Experiment Traffic Overlap Detected'}
                  </div>
                  <div className="mt-0.5">{conflicts[0].reason}</div>
                </div>
              </div>
            )}

            {/* Highlighted Variant Change Box */}
            <div
              className="hover-lift-tile rounded-2xl border p-4 space-y-1.5"
              style={{
                borderColor: 'var(--line)',
                background: 'var(--surface-2)',
                boxShadow: 'inset 3px 0 0 var(--signal)',
              }}
            >
              <div className="text-xs font-medium" style={{ color: 'var(--muted)' }}>
                {t('fieldChange')}
              </div>
              <div className="font-display text-base sm:text-lg font-bold leading-snug">
                {activeBrief.change_to_test}
              </div>
            </div>

            {/* The plan: only the rows a manager needs in order to approve it */}
            <dl className="grid grid-cols-1 sm:grid-cols-12 gap-y-3 gap-x-4 text-xs sm:text-[13.5px]">
              <dt className="sm:col-span-3 font-semibold" style={{ color: 'var(--muted)' }}>
                {t('fieldHypothesis')}
              </dt>
              <dd className="sm:col-span-9">{activeBrief.hypothesis}</dd>

              <dt className="sm:col-span-3 font-semibold" style={{ color: 'var(--muted)' }}>
                {t('fieldMetric')}
              </dt>
              <dd className="sm:col-span-9 space-y-1.5">
                <div>{activeBrief.primary_metric}</div>
                {(activeBrief.guardrail_metrics || []).length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs" style={{ color: 'var(--muted)' }}>
                      {t('fieldGuardrails')}
                    </span>
                    {(activeBrief.guardrail_metrics || []).map((g: string) => (
                      <span key={g} className="rounded-md border px-2 py-0.5 text-xs" style={{ borderColor: 'var(--line)' }}>
                        {g}
                      </span>
                    ))}
                  </div>
                )}
              </dd>

              <dt className="sm:col-span-3 font-semibold" style={{ color: 'var(--muted)' }}>
                {zh ? '样本与周期' : 'Sample & duration'}
              </dt>
              <dd className="sm:col-span-9 flex flex-wrap items-center gap-x-2 gap-y-1">
                <span>
                  <strong className="font-num">{fmtInt(activeBrief.feasibility.per_group)}</strong>
                  {zh ? ' 次尝试 / 组，约 ' : ' attempts per group, about '}
                  <strong className="font-num">{activeBrief.feasibility.weeks}</strong>
                  {zh ? ' 周' : ' weeks'}
                  <span style={{ color: 'var(--muted)' }}>
                    {zh
                      ? `（目标客群每周约 ${fmtInt(activeBrief.feasibility.weekly_attempts)} 次尝试）`
                      : ` (~${fmtInt(activeBrief.feasibility.weekly_attempts)} target attempts a week)`}
                  </span>
                </span>
                {activeBrief.feasibility.feasible ? (
                  <span className="rounded-full px-2.5 py-0.5 text-xs font-semibold" style={{ backgroundColor: 'var(--good-soft)', color: 'var(--good)' }}>
                    {zh ? '周期可行 (≤8周)' : 'Feasible'}
                  </span>
                ) : (
                  <span className="rounded-full px-2.5 py-0.5 text-xs font-semibold" style={{ backgroundColor: 'var(--bad-soft)', color: 'var(--bad)' }}>
                    {zh ? '周期过长' : 'Too long'}
                  </span>
                )}
              </dd>

              <dt className="sm:col-span-3 font-semibold" style={{ color: 'var(--muted)' }}>
                {t('fieldDecision')}
              </dt>
              <dd className="sm:col-span-9">{activeBrief.decision_rule}</dd>

              <dt className="sm:col-span-3 font-semibold" style={{ color: 'var(--muted)' }}>
                {t('fieldRisks')}
              </dt>
              <dd className="sm:col-span-9">
                <ul className="list-disc pl-4 space-y-1">
                  {(activeBrief.risks || []).map((r: string, idx: number) => (
                    <li key={idx}>{r}</li>
                  ))}
                </ul>
              </dd>
            </dl>

            {/* The rest of the plan, folded away: still copied and printed with the brief */}
            <details className="rounded-xl border px-4 py-3 text-xs" style={{ borderColor: 'var(--line)', backgroundColor: 'var(--surface-2)' }}>
              <summary className="cursor-pointer font-semibold" style={{ color: 'var(--muted)' }}>
                {zh ? '完整方案：缺口描述、选择理由、对照组、筛选条件、功效表' : 'Full plan: pattern, why this group, control, target filter, power table'}
              </summary>
              <dl className="mt-3 grid grid-cols-1 sm:grid-cols-12 gap-y-3 gap-x-4 text-xs sm:text-[13px]">
                <dt className="sm:col-span-3 font-semibold" style={{ color: 'var(--muted)' }}>
                  {t('fieldPattern')}
                </dt>
                <dd className="sm:col-span-9">{activeBrief.pattern_statement}</dd>

                <dt className="sm:col-span-3 font-semibold" style={{ color: 'var(--muted)' }}>
                  {t('fieldWhy')}
                </dt>
                <dd className="sm:col-span-9">{activeBrief.why_this_pattern}</dd>

                <dt className="sm:col-span-3 font-semibold" style={{ color: 'var(--muted)' }}>
                  {t('fieldControl')}
                </dt>
                <dd className="sm:col-span-9">{activeBrief.control}</dd>

                <dt className="sm:col-span-3 font-semibold" style={{ color: 'var(--muted)' }}>
                  {t('fieldTarget')}
                </dt>
                <dd className="sm:col-span-9">
                  <code className="font-mono text-xs rounded-md px-2 py-0.5" style={{ backgroundColor: 'var(--surface)' }}>
                    {activeBrief.target_filter}
                  </code>
                </dd>

                <dt className="sm:col-span-3 font-semibold" style={{ color: 'var(--muted)' }}>
                  {zh ? '可检测提升' : 'Detectable lift'}
                </dt>
                <dd className="sm:col-span-9">
                  {zh ? '可检测 ' : 'Detects a '}
                  <strong className="font-num">{fmtPct(activeBrief.relative_lift, 0)}</strong>
                  {zh ? ' 相对提升 ' : ' relative lift '}
                  (<span className="font-num">{fmtPct(seg.rate)} → {fmtPct(activeBrief.feasibility.target_rate)}</span>), α = 0.05, 80% power.
                </dd>
              </dl>
              <div className="mt-4 overflow-x-auto">
                <div className="font-semibold mb-1.5" style={{ color: 'var(--muted)' }}>
                  {t('liftTableSummary')}
                </div>
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b" style={{ borderColor: 'var(--line)', color: 'var(--muted)' }}>
                      <th className="py-1.5 text-right font-medium">{zh ? '相对提升 (MDE)' : 'Min. lift'}</th>
                      <th className="py-1.5 text-right font-medium">{zh ? '目标转化率' : 'Target rate'}</th>
                      <th className="py-1.5 text-right font-medium">{zh ? '每组所需样本' : 'Per group'}</th>
                      <th className="py-1.5 text-right font-medium">{zh ? '预计周数' : 'Weeks'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(activeBrief.lift_table || []).map((row: any) => {
                      const isCurr = row.relative_lift === activeBrief.relative_lift;
                      return (
                        <tr
                          key={row.relative_lift}
                          className="border-b last:border-0 font-num"
                          style={{
                            borderColor: 'var(--line)',
                            fontWeight: isCurr ? 700 : 400,
                            boxShadow: isCurr ? 'inset 3px 0 0 var(--signal)' : 'none',
                          }}
                        >
                          <td className="py-1.5 text-right">{fmtPct(row.relative_lift, 0)}</td>
                          <td className="py-1.5 text-right">{fmtPct(row.target_rate)}</td>
                          <td className="py-1.5 text-right">{fmtInt(row.per_group)}</td>
                          <td className="py-1.5 text-right">{row.weeks} {zh ? '周' : 'wk'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </details>

            {/* Primary Shimmering AI Action Bar */}
            <div className="no-print flex flex-wrap items-center gap-2.5 pt-1">
              <button
                type="button"
                disabled={agentBusy}
                onClick={handleRunAgent}
                className="btn-aurora inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-xs sm:text-sm font-bold cursor-pointer disabled:opacity-50"
              >
                {agentBusy ? <Sparkles className="w-4 h-4 animate-spin" /> : <Bot className="w-4 h-4" />}
                {agentBusy
                  ? zh
                    ? 'AI Agent 正在调用统计工具…'
                    : 'Agent calling tools & verifying…'
                  : activeBrief.source === 'ai'
                  ? t('askAgentAgain')
                  : t('askAgentBtn')}
              </button>

              <button
                type="button"
                onClick={handleCopyBrief}
                className="glass-card inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2.5 text-xs font-bold cursor-pointer hover:border-[var(--accent)]"
              >
                <Copy className="w-3.5 h-3.5" />
                {t('copyBrief')}
              </button>

              <button
                type="button"
                onClick={() => window.print()}
                className="glass-card inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2.5 text-xs font-bold cursor-pointer hover:border-[var(--accent)]"
              >
                <Printer className="w-3.5 h-3.5" />
                {t('printBrief')}
              </button>

              <button
                type="button"
                onClick={() =>
                  openAuthedHtml(`/api/reports/current.html?pattern_key=${encodeURIComponent(seg.key)}`).catch((e: any) =>
                    showToast(e.message || 'Report failed')
                  )
                }
                className="glass-card inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2.5 text-xs font-bold cursor-pointer hover:border-[var(--accent)]"
              >
                <FileText className="w-3.5 h-3.5" />
                {zh ? '一页周报' : 'One-page report'}
              </button>
            </div>

            {/* macOS Terminal Style Agent Tool Execution Trace */}
            {agentTrace && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                className="rounded-2xl overflow-hidden border border-[#2a2f37] bg-[#14171c] text-[var(--good)] shadow-xl"
              >
                <div className="flex items-center justify-between px-3.5 py-2 bg-[#1e2228] border-b border-[#2a2f37]">
                  <div className="flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-[var(--bad)]" />
                    <span className="h-2.5 w-2.5 rounded-full bg-[var(--warn)]" />
                    <span className="h-2.5 w-2.5 rounded-full bg-[var(--good)]" />
                    <span className="ml-2 text-[11px] font-num text-[var(--muted)]">
                      agent-tool-trace.log
                    </span>
                  </div>
                  <span className="text-[11px] text-[#9aa1ac]">{zh ? '工具调用记录' : 'Tool calls'}</span>
                </div>
                <pre className="max-h-48 overflow-auto p-3.5 text-xs font-num whitespace-pre-wrap leading-relaxed">
                  {agentTrace}
                </pre>
              </motion.div>
            )}

            {/* Step 5: Manager Governance & Approval */}
            <div className="no-print border-t pt-4 space-y-3" style={{ borderColor: 'var(--line)' }}>
              <div className="flex items-center justify-between">
                <span className="font-display font-bold text-sm">{t('approvalTitle')}</span>
                <span className="text-xs font-num" style={{ color: 'var(--muted)' }}>
                  Role: {workspace?.role}
                </span>
              </div>

              {loggedExpCode ? (
                <div
                  className="rounded-xl p-3.5 text-xs font-bold flex items-center justify-between border"
                  style={{ borderColor: 'var(--good)', backgroundColor: 'var(--good-soft)', color: 'var(--good)' }}
                >
                  <span className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4" />
                    {zh
                      ? `已登记编号 ${loggedExpCode} 并同步至 A/B 实验生命周期库`
                      : `Logged as ${loggedExpCode} in Experiment Lab`}
                  </span>
                  <button type="button" onClick={() => setActiveTab('lab')} className="underline cursor-pointer">
                    {zh ? '前往实验库查看 →' : 'Open Experiment Lab →'}
                  </button>
                </div>
              ) : (
                <div className="space-y-3 rounded-xl border p-4" style={{ borderColor: 'var(--line)', backgroundColor: 'var(--surface-2)' }}>
                  {canApprove ? (
                    <>
                      <label className="text-xs flex flex-col gap-1.5">
                        <span className="font-semibold" style={{ color: 'var(--muted)' }}>{t('approverLabel')}</span>
                        <input
                          type="text"
                          readOnly
                          value={approverName}
                          aria-describedby="approver-hint"
                          className="rounded-xl border px-3.5 py-2 text-xs"
                          style={{ borderColor: 'var(--line)', backgroundColor: 'var(--surface-solid)' }}
                        />
                        <span id="approver-hint" style={{ color: 'var(--muted)' }}>
                          {zh ? '审批记录使用当前登录账号，不能填写他人姓名。' : 'The approval is recorded under the signed-in account; it cannot be signed in someone else’s name.'}
                        </span>
                      </label>

                      <label className="flex items-start gap-2.5 text-xs cursor-pointer">
                        <input
                          type="checkbox"
                          checked={approveChecked}
                          onChange={(e) => setApproveChecked(e.target.checked)}
                          className="mt-0.5 accent-[var(--ink)]"
                        />
                        <span>{activeBrief.manager_question}</span>
                      </label>
                    </>
                  ) : (
                    <p className="text-xs" style={{ color: 'var(--muted)' }}>
                      {zh
                        ? '你的角色是分析师：可以提交审批，但只有电商负责人或管理员能批准实验。'
                        : 'You are signed in as an Analyst: you can submit this brief, but only the E-Commerce Lead or an Admin can approve it.'}
                    </p>
                  )}

                  <div className="flex flex-wrap gap-2.5">
                    {canApprove && (
                      <button
                        type="button"
                        disabled={approveBusy || !approveChecked || approverName.trim().length < 2}
                        onClick={() => handleCreateExperiment(true)}
                        className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-bold cursor-pointer text-[var(--accent-ink)] transition hover:brightness-110 disabled:opacity-40"
                        style={{
                          background: 'var(--good)',
                          boxShadow: 'none',
                        }}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {t('approveAndLog')}
                      </button>
                    )}

                    {!canApprove && (
                      <button
                        type="button"
                        disabled={approveBusy}
                        onClick={() => handleCreateExperiment(false)}
                        className="glass-card inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-bold cursor-pointer hover:border-[var(--accent)]"
                      >
                        <Send className="w-3.5 h-3.5 text-[var(--accent)]" />
                        {t('submitForReview')}
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </SpotlightCard>
        </div>
        </>
      ) : (
        <SpotlightCard className="p-6">
          <h2 className="font-display text-lg font-bold">
            {zh ? '本周未检测到满足最小样本阈值的显著转化缺口' : 'No statistically clear gap detected this week'}
          </h2>
        </SpotlightCard>
      )}
    </div>
  );
};
