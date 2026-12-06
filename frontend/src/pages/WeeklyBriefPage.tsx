import React, { useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Activity,
  AlertTriangle,
  Bot,
  CheckCircle2,
  Copy,
  Layers,
  Printer,
  Send,
  ShieldAlert,
  Sparkles,
  Target,
  TrendingUp,
} from 'lucide-react';
import { apiFetch } from '../api/client';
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
          ice_impact: activeBrief.ice?.impact || 8.0,
          ice_confidence: activeBrief.ice?.confidence || 7.5,
          ice_ease: activeBrief.ice?.ease || 8.0,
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
        <div className="w-8 h-8 rounded-full border-2 border-indigo-500 border-t-transparent animate-spin" />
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
        <SpotlightCard className="p-6 space-y-3 border-rose-500/50">
          <div className="flex items-center gap-2 font-bold text-base text-rose-400">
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
      color: '#06b6d4',
      grad: 'linear-gradient(135deg, #06b6d4, #3b82f6)',
      num: ds.usable_rows,
      fmt: (v: number) => fmtInt(v),
      sub: zh ? `总原始行 ${fmtInt(ds.total_rows)} · 约 ${ds.weeks_covered} 周` : `of ${fmtInt(ds.total_rows)} raw · ~${ds.weeks_covered} wks`,
    },
    {
      label: t('kpiOverallRate'),
      icon: <Target className="w-4 h-4" />,
      color: '#10b981',
      grad: 'linear-gradient(135deg, #10b981, #14b8a6)',
      num: ds.booking_rate,
      fmt: (v: number) => fmtPct(v),
      sub: `${fmtInt(ds.bookings)} ${zh ? '笔已完成出票' : 'completed bookings'}`,
    },
    {
      label: t('kpiClearGaps'),
      icon: <Layers className="w-4 h-4" />,
      color: '#8b5cf6',
      grad: 'linear-gradient(135deg, #8b5cf6, #ec4899)',
      num: overview.total_clear_gaps,
      fmt: (v: number) => fmtInt(v),
      sub: zh ? `最小样本阈值 ≥ ${fmtInt(ds.min_n)}` : `groups ≥ ${fmtInt(ds.min_n)} attempts`,
    },
    {
      label: t('kpiMonthlyAtStake'),
      icon: <TrendingUp className="w-4 h-4" />,
      color: '#f59e0b',
      grad: 'linear-gradient(135deg, #f59e0b, #ef4444)',
      num: seg?.monthly_gbv_at_stake || 0,
      fmt: (v: number) => fmtCurrency(v, currency),
      sub: seg
        ? seg.aov_source === 'assumption'
          ? zh
            ? `估算：假设每单 ${fmtCurrency(seg.effective_aov, currency)}`
            : `Estimate: assumes ${fmtCurrency(seg.effective_aov, currency)}/booking`
          : zh
          ? `毛利约 ${fmtCurrency(seg.monthly_margin_at_stake, currency)}/月`
          : `~${fmtCurrency(seg.monthly_margin_at_stake, currency)}/mo gross margin`
        : '—',
    },
  ];

  return (
    <div className="space-y-6">
      {/* 5-Step Interactive 3D Pipeline Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        {pipeline.map((s: any, idx: number) => {
          const barGrad =
            s.state === 'done'
              ? 'linear-gradient(90deg, #10b981, #06b6d4)'
              : s.state === 'ai'
              ? 'linear-gradient(90deg, #6366f1, #d946ef)'
              : s.state === 'block'
              ? 'linear-gradient(90deg, #f43f5e, #fb7185)'
              : 'linear-gradient(90deg, #f59e0b, #fbbf24)';
          const dotColor =
            s.state === 'done'
              ? '#10b981'
              : s.state === 'ai'
              ? '#a855f7'
              : s.state === 'block'
              ? '#f43f5e'
              : '#f59e0b';
          const stepNavMap: Record<number, 'check' | 'compare' | 'model' | 'week' | 'lab'> = {
            1: 'check',
            2: 'compare',
            3: 'model',
            4: 'week',
            5: 'lab',
          };

          return (
            <SpotlightCard
              key={s.step}
              interactive
              delay={idx * 0.04}
              onClick={() => setActiveTab(stepNavMap[s.step] || 'week')}
              className="group p-3.5 overflow-hidden"
            >
              <div className="absolute top-0 inset-x-0 h-1 transition-all duration-300 group-hover:h-1.5" style={{ background: barGrad }} />
              <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--muted)' }}>
                <span className="group-hover:text-cyan-400 transition-colors">
                  {s.step} · {s.title}
                </span>
                <span
                  className="h-2.5 w-2.5 rounded-full transition-transform duration-300 group-hover:scale-125"
                  style={{ backgroundColor: dotColor, boxShadow: `0 0 12px ${dotColor}` }}
                />
              </div>
              <div className="font-display font-bold text-sm mt-1 truncate group-hover:translate-x-0.5 transition-transform">
                {s.value}
              </div>
              <div className="text-xs truncate mt-0.5" style={{ color: 'var(--muted)' }}>
                {s.detail}
              </div>
            </SpotlightCard>
          );
        })}
      </div>

      {/* 4 Multi-Spectrum Animated KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        {kpiCards.map((k, idx) => (
          <SpotlightCard key={k.label} interactive delay={0.08 + idx * 0.05} className="group p-4 cursor-default">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold group-hover:text-[var(--ink)] transition-colors" style={{ color: 'var(--muted)' }}>
                {k.label}
              </span>
              <div
                className="w-9 h-9 rounded-xl flex items-center justify-center text-white shadow-md transition-transform duration-300 group-hover:scale-115 group-hover:rotate-6"
                style={{ background: k.grad, boxShadow: `0 6px 18px -2px ${k.color}85` }}
              >
                {k.icon}
              </div>
            </div>
            <div className="font-num text-2xl font-extrabold mt-2 tracking-tight transition-transform duration-300 group-hover:translate-x-0.5">
              <AnimatedCounter value={k.num} formatter={k.fmt} />
            </div>
            <div className="text-[11px] mt-1 truncate" style={{ color: 'var(--muted)' }}>
              {k.sub}
            </div>
          </SpotlightCard>
        ))}
      </div>

      {/* Main 2-Column Decision Brief */}
      {seg && activeBrief ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* LEFT CARD: Verifiable Booking Pattern */}
          <SpotlightCard delay={0.16} className="lg:col-span-5 p-5 sm:p-6 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div className="text-xs font-bold uppercase tracking-wider text-gradient-brand">
                {t('patternEyebrow')}
              </div>
              <div className="flex flex-wrap gap-1.5">
                <span className="rounded-full px-2.5 py-0.5 text-[11px] font-bold" style={{ backgroundColor: 'var(--good-soft)', color: 'var(--good)' }}>
                  Clear gap
                </span>
                <span className="rounded-full px-2.5 py-0.5 text-[11px] font-bold" style={{ backgroundColor: 'var(--info-soft)', color: 'var(--info)' }}>
                  {seg.lever_label}
                </span>
              </div>
            </div>

            <p className="font-display text-lg sm:text-xl font-bold leading-snug">
              {seg.label}: <span className="font-num text-rose-400">{fmtPct(seg.rate)}</span>{' '}
              {zh ? '的预订尝试最终完成付款，对比 ' : 'of attempts ended in a booking, vs. '}
              <span className="font-num text-cyan-400">{fmtPct(seg.cmp.rate)}</span>{' '}
              {zh ? `(${seg.cmp.label})` : `for ${seg.cmp.label}`}.
            </p>

            {/* Visual Conversion Chasm Bar Chart */}
            <ConversionGapVisual
              targetLabel={seg.label}
              targetRate={seg.rate}
              cmpLabel={seg.cmp.label}
              cmpRate={seg.cmp.rate}
              sameCountryRate={scCheck?.cmp_rate_same_countries}
              zh={zh}
            />

            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-xs rounded-xl border p-3.5" style={{ borderColor: 'var(--line)', backgroundColor: 'var(--surface-2)' }}>
              <div>
                <dt style={{ color: 'var(--muted)' }}>{t('attemptsBookings')}</dt>
                <dd className="font-num font-bold text-sm mt-0.5">
                  {fmtInt(seg.n)} · {fmtInt(seg.b)}
                </dd>
              </div>
              <div>
                <dt style={{ color: 'var(--muted)' }}>{t('ci95Range')}</dt>
                <dd className="font-num font-bold text-sm mt-0.5">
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
                    <span className="rounded-md px-1.5 py-0.5 text-[10px] font-sans font-bold" style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}>
                      {t('likeForLike')}
                    </span>
                  )}
                </dd>
              </div>
              <div>
                <dt style={{ color: 'var(--muted)' }}>{t('difference')}</dt>
                <dd className="font-num font-bold text-sm mt-0.5 text-rose-400">
                  {fmtPts(seg.diff)} · {fmtPval(seg.p)}
                </dd>
              </div>
              <div>
                <dt style={{ color: 'var(--muted)' }}>{t('bookingsAtStake')}</dt>
                <dd className="font-num font-bold text-sm mt-0.5">
                  ≈ {fmtInt(seg.at_stake)}
                </dd>
              </div>
              <div>
                <dt style={{ color: 'var(--muted)' }}>{t('revenueAtStake')}</dt>
                <dd className="font-num font-bold text-sm mt-0.5 text-amber-400">
                  {fmtCurrency(seg.monthly_gbv_at_stake, currency)}/mo
                </dd>
                <dd className="text-[11px] mt-0.5" style={{ color: 'var(--muted)' }}>
                  {seg.aov_source === 'assumption'
                    ? zh
                      ? `假设每单 ${fmtCurrency(seg.effective_aov, currency)}（可在设置中修改），且差距完全消除`
                      : `Assumes ${fmtCurrency(seg.effective_aov, currency)} per booking (edit in Settings) and that the gap closes fully`
                    : zh
                    ? '假设差距完全消除'
                    : 'Assumes the gap closes fully'}
                </dd>
              </div>
            </dl>

            {/* Verify It Yourself SQL/Excel Box */}
            <div
              className="rounded-xl border border-dashed p-3.5 text-xs space-y-1"
              style={{ borderColor: 'var(--line-strong)', backgroundColor: 'var(--accent-soft)' }}
            >
              <div className="font-bold" style={{ color: 'var(--accent)' }}>
                {t('verifyYourself')}
              </div>
              <div className="font-num text-[11.5px] leading-relaxed">{seg.verify}</div>
            </div>

            {/* Same-Country Standardization Check */}
            {scCheck && (
              <div className="rounded-xl border p-3.5 space-y-1 text-xs" style={{ borderColor: 'var(--line)', backgroundColor: 'var(--surface-2)' }}>
                <div className="font-bold text-[13px] text-emerald-400">{t('sameCountryTitle')}</div>
                <p leading-relaxed="true">
                  {zh ? (
                    <>
                      如果对照组（{scCheck.compared_with}）旅客具有与当前客群完全一致的国家构成，其预订率将达{' '}
                      <strong className="font-num">{fmtPct(scCheck.cmp_rate_same_countries)}</strong>（对比当前组{' '}
                      <strong className="font-num">{fmtPct(scCheck.group_rate)}</strong>）。
                      {scCheck.gap_widens ? (
                        <strong> 差距反而扩大，排除国家分布混杂。</strong>
                      ) : (
                        ' 部分差距可由客源国分布解释。'
                      )}
                    </>
                  ) : (
                    <>
                      If {scCheck.compared_with} travelers came from the exact same countries as this group, their booking rate would be{' '}
                      <strong className="font-num">{fmtPct(scCheck.cmp_rate_same_countries)}</strong> vs.{' '}
                      <strong className="font-num">{fmtPct(scCheck.group_rate)}</strong>.{' '}
                      {scCheck.gap_widens ? (
                        <strong>The gap widens — traveler origin does not explain it.</strong>
                      ) : (
                        'Partly explained by traveler origin mix.'
                      )}
                    </>
                  )}
                </p>
              </div>
            )}

            {/* Cross-Device Telemetry */}
            {crossDevice && (
              <div className="rounded-xl border p-3.5 space-y-1 text-xs" style={{ borderColor: 'var(--info)', backgroundColor: 'var(--info-soft)' }}>
                <div className="font-bold text-[13px]" style={{ color: 'var(--info)' }}>
                  {t('crossDeviceTitle')}
                </div>
                <p>
                  {zh
                    ? `基于 visitor_id 跨端追踪：${fmtInt(crossDevice.tracked_mobile_visitors)} 名移动端访客中有 ${fmtInt(crossDevice.switched_to_web_bookings)} 人 (${fmtPct(crossDevice.cross_device_switch_rate)}) 随后在桌面端完成购票。`
                    : `${fmtInt(crossDevice.switched_to_web_bookings)} of ${fmtInt(crossDevice.tracked_mobile_visitors)} mobile visitors (${fmtPct(crossDevice.cross_device_switch_rate)}) later completed checkout on desktop.`}
                  {crossDevice.simulated &&
                    (zh
                      ? '（模拟数据：这个比例是生成代码设定的，不是真实发现）'
                      : ' (SIMULATED data: this share is set by the data generator, not a real finding.)')}
                </p>
              </div>
            )}

            {/* Model Attribution Bars */}
            {modelCheck && (
              <div className="rounded-xl border p-3.5 space-y-2 text-xs" style={{ borderColor: 'var(--line)', backgroundColor: 'var(--surface-2)' }}>
                <div className="flex items-center justify-between">
                  <span className="font-bold text-[13px]">{t('modelCheckTitle')}</span>
                  <span className="font-num text-[11px] rounded-md px-2 py-0.5" style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}>
                    Top-20% Share: {fmtPct(modelCheck.share_in_top_fifth, 0)}
                  </span>
                </div>
                <div className="space-y-1.5 pt-1">
                  {(modelCheck.drivers || []).slice(0, 3).map((d: any) => {
                    const pos = d.effect > 0;
                    const barW = Math.min(100, Math.abs(d.effect) * 900);
                    return (
                      <div key={d.feature} className="space-y-0.5">
                        <div className="flex justify-between text-[11.5px]">
                          <span className="font-medium">{d.label}</span>
                          <span className="font-num font-bold" style={{ color: pos ? 'var(--good)' : 'var(--bad)' }}>
                            {pos ? '+' : '−'}
                            {Math.abs(d.effect).toFixed(3)}
                          </span>
                        </div>
                        <div className="h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--paper)' }}>
                          <motion.div
                            className="h-full rounded-full"
                            style={{
                              background: pos
                                ? 'linear-gradient(90deg, #10b981, #34d399)'
                                : 'linear-gradient(90deg, #f43f5e, #fb7185)',
                            }}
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

            {/* Other Clear Gaps Switcher */}
            <div className="pt-2 border-t space-y-2" style={{ borderColor: 'var(--line)' }}>
              <div className="font-bold text-[13px]">{t('otherClearGaps')}</div>
              <div className="space-y-1.5">
                {(overview.candidates || []).slice(0, 6).map((c: any) => {
                  const isSel = c.key === seg.key;
                  return (
                    <div
                      key={c.key}
                      onClick={() => !isSel && setSelectedPatternKey(c.key)}
                      className={`hover-lift-tile flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${!isSel ? 'cursor-pointer' : ''}`}
                      style={{
                        borderColor: isSel ? 'var(--line-strong)' : 'var(--line)',
                        background: isSel
                          ? 'linear-gradient(90deg, rgba(99, 102, 241, 0.18) 0%, rgba(6, 182, 212, 0.08) 100%)'
                          : 'var(--surface-2)',
                      }}
                    >
                      <div className="min-w-0">
                        <div className="font-bold truncate">{c.label}</div>
                        <div className="font-num text-[11px]" style={{ color: 'var(--muted)' }}>
                          {fmtPct(c.rate)} vs {fmtPct(c.cmp.rate)} · ≈{fmtInt(c.at_stake)} {zh ? '单' : 'at stake'} · {c.lever_label}
                        </div>
                      </div>
                      {isSel ? (
                        <span className="rounded-lg px-2.5 py-1 text-[11px] font-bold shrink-0 text-white" style={{ background: 'linear-gradient(135deg, #4f46e5, #7c3aed)' }}>
                          {t('selected')}
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setSelectedPatternKey(c.key)}
                          className="rounded-lg border px-2.5 py-1 text-[11px] font-bold shrink-0 cursor-pointer hover:border-[var(--accent)] transition"
                          style={{ borderColor: 'var(--line)', backgroundColor: 'var(--surface-solid)' }}
                        >
                          {t('useThis')}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </SpotlightCard>

          {/* RIGHT CARD: Experiment Brief, AI Agent & Governance */}
          <SpotlightCard delay={0.22} className="lg:col-span-7 p-5 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b pb-4" style={{ borderColor: 'var(--line)' }}>
              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-gradient-brand">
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
                  label="ICE Score"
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
                borderColor: 'var(--line-strong)',
                background: 'linear-gradient(135deg, rgba(99, 102, 241, 0.14) 0%, rgba(6, 182, 212, 0.08) 100%)',
              }}
            >
              <div className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--accent)' }}>
                {t('fieldChange')}
              </div>
              <div className="font-display text-base sm:text-lg font-bold leading-snug">
                {activeBrief.change_to_test}
              </div>
            </div>

            {/* Structured Brief Definition List */}
            <dl className="grid grid-cols-1 sm:grid-cols-12 gap-y-3 gap-x-4 text-xs sm:text-[13.5px]">
              <dt className="sm:col-span-3 font-semibold" style={{ color: 'var(--muted)' }}>
                {t('fieldPattern')}
              </dt>
              <dd className="sm:col-span-9">{activeBrief.pattern_statement}</dd>

              <dt className="sm:col-span-3 font-semibold" style={{ color: 'var(--muted)' }}>
                {t('fieldWhy')}
              </dt>
              <dd className="sm:col-span-9">{activeBrief.why_this_pattern}</dd>

              <dt className="sm:col-span-3 font-semibold" style={{ color: 'var(--muted)' }}>
                {t('fieldHypothesis')}
              </dt>
              <dd className="sm:col-span-9">{activeBrief.hypothesis}</dd>

              <dt className="sm:col-span-3 font-semibold" style={{ color: 'var(--muted)' }}>
                {t('fieldControl')}
              </dt>
              <dd className="sm:col-span-9">{activeBrief.control}</dd>

              <dt className="sm:col-span-3 font-semibold" style={{ color: 'var(--muted)' }}>
                {t('fieldTarget')}
              </dt>
              <dd className="sm:col-span-9">
                <code className="font-num text-xs rounded-md px-2 py-0.5" style={{ backgroundColor: 'var(--surface-2)' }}>
                  {activeBrief.target_filter}
                </code>
              </dd>

              <dt className="sm:col-span-3 font-semibold" style={{ color: 'var(--muted)' }}>
                {t('fieldMetric')}
              </dt>
              <dd className="sm:col-span-9">{activeBrief.primary_metric}</dd>

              <dt className="sm:col-span-3 font-semibold" style={{ color: 'var(--muted)' }}>
                {t('fieldGuardrails')}
              </dt>
              <dd className="sm:col-span-9 flex flex-wrap gap-1.5">
                {(activeBrief.guardrail_metrics || []).map((g: string) => (
                  <span key={g} className="rounded-lg border px-2 py-0.5 text-xs" style={{ borderColor: 'var(--line)', backgroundColor: 'var(--surface-2)' }}>
                    {g}
                  </span>
                ))}
              </dd>

              <dt className="sm:col-span-3 font-semibold" style={{ color: 'var(--muted)' }}>
                {t('fieldSample')}
              </dt>
              <dd className="sm:col-span-9">
                <strong className="font-num text-cyan-400">{fmtInt(activeBrief.feasibility.per_group)}</strong>{' '}
                {zh ? '次尝试 / 组，用于检测 ' : 'attempts per group to detect a '}
                <strong className="font-num">{fmtPct(activeBrief.relative_lift, 0)}</strong>{' '}
                {zh ? '相对提升 ' : 'relative lift '}
                (<span className="font-num">{fmtPct(seg.rate)} → {fmtPct(activeBrief.feasibility.target_rate)}</span>), α = 0.05, 80% power.
              </dd>

              <dt className="sm:col-span-3 font-semibold" style={{ color: 'var(--muted)' }}>
                {t('fieldDuration')}
              </dt>
              <dd className="sm:col-span-9 flex flex-wrap items-center gap-2">
                <span>
                  <strong className="font-num">{activeBrief.feasibility.weeks}</strong>{' '}
                  {zh ? '周（目标客群周均流量约 ' : 'weeks at ~'}
                  <span className="font-num">{fmtInt(activeBrief.feasibility.weekly_attempts)}</span>
                  {zh ? ' 次尝试）' : ' target attempts/week'}
                </span>
                {activeBrief.feasibility.feasible ? (
                  <span className="rounded-full px-2.5 py-0.5 text-xs font-bold" style={{ backgroundColor: 'var(--good-soft)', color: 'var(--good)' }}>
                    {zh ? '周期可行 (≤8周)' : 'Feasible'}
                  </span>
                ) : (
                  <span className="rounded-full px-2.5 py-0.5 text-xs font-bold" style={{ backgroundColor: 'var(--bad-soft)', color: 'var(--bad)' }}>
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

            {/* Collapsible Power Curve */}
            <details className="rounded-xl border p-3.5 text-xs" style={{ borderColor: 'var(--line)', backgroundColor: 'var(--surface-2)' }}>
              <summary className="cursor-pointer font-bold" style={{ color: 'var(--muted)' }}>
                {t('liftTableSummary')}
              </summary>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b" style={{ borderColor: 'var(--line)', color: 'var(--muted)' }}>
                      <th className="py-1.5 text-right">{zh ? '相对提升 (MDE)' : 'Min. Lift'}</th>
                      <th className="py-1.5 text-right">{zh ? '目标转化率' : 'Target Rate'}</th>
                      <th className="py-1.5 text-right">{zh ? '每组所需样本' : 'Per Group'}</th>
                      <th className="py-1.5 text-right">{zh ? '预计周数' : 'Weeks'}</th>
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
                            color: isCurr ? 'var(--accent)' : 'var(--ink)',
                          }}
                        >
                          <td className="py-1.5 text-right">{fmtPct(row.relative_lift, 0)}</td>
                          <td className="py-1.5 text-right">{fmtPct(row.target_rate)}</td>
                          <td className="py-1.5 text-right">{fmtInt(row.per_group)}</td>
                          <td className="py-1.5 text-right">{row.weeks} wk</td>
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
            </div>

            {/* macOS Terminal Style Agent Tool Execution Trace */}
            {agentTrace && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                className="rounded-2xl overflow-hidden border border-slate-700/70 bg-[#0b1020] text-emerald-300 shadow-xl"
              >
                <div className="flex items-center justify-between px-3.5 py-2 bg-[#131b31] border-b border-slate-700/70">
                  <div className="flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-rose-500" />
                    <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
                    <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
                    <span className="ml-2 text-[11px] font-num text-slate-400">
                      agent-tool-trace.log
                    </span>
                  </div>
                  <span className="text-[10px] font-num text-cyan-400 uppercase">Verified Execution</span>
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
                          className="mt-0.5 accent-indigo-500"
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
                        className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-bold cursor-pointer text-white transition hover:brightness-110 disabled:opacity-40"
                        style={{
                          background: 'linear-gradient(135deg, #059669 0%, #10b981 100%)',
                          boxShadow: '0 6px 18px -4px rgba(16, 185, 129, 0.5)',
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
                        <Send className="w-3.5 h-3.5 text-indigo-400" />
                        {t('submitForReview')}
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </SpotlightCard>
        </div>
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
