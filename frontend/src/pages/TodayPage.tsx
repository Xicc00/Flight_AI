import React, { useCallback, useEffect, useState } from 'react';
import { Banknote, BellRing, Bot, Copy, Download, FileUp, LockKeyhole, PhoneCall, Play, RotateCcw, Send, Sparkles, Target, TrendingUp, Users } from 'lucide-react';
import { apiFetch } from '../api/client';
import { ChanceBar, LineChart } from '../components/Charts';
import { SpotlightCard } from '../components/MotionPrimitives';
import { PageHeader, StatCard } from '../components/PageHeader';
import { useApp } from '../context/AppContext';
import { fmtCurrency, fmtInt, fmtPct } from '../utils/format';
import { ACTION_COLOR, ACTION_ORDER, ACTION_SOFT, actionHint, actionLabel, downloadCsv, pts, reasonText } from '../utils/winback';

const ACTION_ICON = { agent_call: PhoneCall, price_lock: LockKeyhole, reminder: BellRing } as const;

const PAGE = 25;

const Reasons: React.FC<{ reasons: any[]; zh: boolean }> = ({ reasons, zh }) => (
  <span className="flex flex-wrap gap-1">
    {reasons.map((r: any) => (
      <span
        key={r.factor}
        className="rounded-md px-1.5 py-0.5 text-[11px] whitespace-nowrap"
        style={{ backgroundColor: r.effect >= 0 ? 'var(--good-soft)' : 'var(--bad-soft)', color: r.effect >= 0 ? 'var(--good)' : 'var(--bad)' }}
      >
        {reasonText(r.factor, r.value, zh)} {pts(r.effect, 0)}
      </span>
    ))}
  </span>
);

export const TodayPage: React.FC = () => {
  const { lang, showToast, dataVersion, openAttempt, setActiveTab, workspace } = useApp();
  const zh = lang === 'zh';
  const canApprove = workspace?.role === 'approver' || workspace?.role === 'admin';
  const [plan, setPlan] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<string | null>(null);
  const [start, setStart] = useState(0);
  const [agent, setAgent] = useState<any>(null);
  const [agentBusy, setAgentBusy] = useState(false);
  const [showTrace, setShowTrace] = useState(false);
  const [campName, setCampName] = useState('');
  const [campOnlyFilter, setCampOnlyFilter] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [scored, setScored] = useState<any>(null);

  const load = useCallback(async () => {
    try {
      const q = new URLSearchParams({ start: String(start), limit: String(PAGE) });
      if (filter) q.set('action', filter);
      setPlan(await apiFetch(`/api/actions/plan?${q.toString()}`));
      setError(null);
    } catch (e: any) {
      setError(e.message || 'Failed to load the win-back plan');
    }
  }, [filter, start]);

  useEffect(() => {
    load();
  }, [load, dataVersion, workspace?.id]);

  const runAgent = async () => {
    setAgentBusy(true);
    try {
      const res = await apiFetch('/api/actions/agent', { method: 'POST', body: JSON.stringify({ language: lang }) });
      setAgent(res);
      showToast(
        res.mode === 'live_llm'
          ? zh
            ? `AI（${res.provider}）已写好简报和跟进文案`
            : `AI (${res.provider}) wrote the briefing and messages`
          : res.ai_limited
            ? zh
              ? '已达到 AI 使用上限：改用规则模板（未使用 AI）'
              : 'AI usage limit reached — rule-based templates (no AI used)'
            : zh
              ? '未配置 AI key：使用规则模板（未使用 AI）'
              : 'No AI key set — rule-based templates (no AI used)'
      );
    } catch (e: any) {
      showToast(e.message || 'Agent failed');
    } finally {
      setAgentBusy(false);
    }
  };

  const createCampaign = async (approve: boolean) => {
    setBusy('camp');
    try {
      const c = await apiFetch('/api/actions/campaigns', {
        method: 'POST',
        body: JSON.stringify({
          name: campName.trim(),
          action: campOnlyFilter && filter ? filter : null,
          agent_run_id: agent?.run_id ?? null,
          messages: agent?.messages ?? null,
          language: lang,
          approve_immediately: approve,
        }),
      });
      showToast(
        zh
          ? `${c.code} 已创建：联系 ${fmtInt(c.summary.contacts)} 人，留出 ${fmtInt(c.summary.holdout)} 人作对照`
          : `${c.code} created: ${fmtInt(c.summary.contacts)} to contact, ${fmtInt(c.summary.holdout)} held out`
      );
      setCampName('');
      setActiveTab('campaigns');
    } catch (e: any) {
      showToast(e.message || 'Could not create the campaign');
    } finally {
      setBusy(null);
    }
  };

  const scoreFile = async (file: File | null, sample = false) => {
    setBusy('score');
    try {
      let res;
      if (sample) {
        res = await apiFetch('/api/predict/score-file?sample=true', { method: 'POST' });
      } else {
        if (!file) return;
        const fd = new FormData();
        fd.append('file', file);
        res = await apiFetch('/api/predict/score-file', { method: 'POST', body: fd });
      }
      setScored(res);
    } catch (e: any) {
      showToast(e.message || 'Scoring failed');
    } finally {
      setBusy(null);
    }
  };

  const exportScored = () => {
    if (!scored) return;
    downloadCsv(
      `scored-${scored.file}`,
      ['rank', 'row', 'booking_chance', 'follow_up', 'expected_gain', 'route', 'booking_origin', 'sales_channel', 'purchase_lead', 'main_reasons'],
      scored.rows.map((r: any) => [
        r.rank,
        r.idx + 1,
        r.chance,
        r.action,
        r.expected_gain,
        r.attempt.route,
        r.attempt.market,
        r.attempt.channel,
        r.attempt.lead,
        r.reasons.map((x: any) => `${reasonText(x.factor, x.value, false)} ${pts(x.effect, 0)}`).join('; '),
      ])
    );
  };

  if (error) {
    return (
      <SpotlightCard className="p-6 space-y-2">
        <h2 className="font-display text-lg font-bold">{zh ? '还不能生成挽回名单' : 'The win-back list is not ready'}</h2>
        <p className="text-sm" style={{ color: 'var(--muted)' }}>
          {error}
        </p>
        <div className="flex gap-2 text-xs">
          <button type="button" onClick={() => setActiveTab('check')} className="btn-ghost rounded-lg px-3 py-1.5 font-semibold cursor-pointer">
            {zh ? '去数据体检' : 'Open Data check'}
          </button>
          <button type="button" onClick={() => setActiveTab('model')} className="btn-ghost rounded-lg px-3 py-1.5 font-semibold cursor-pointer">
            {zh ? '去模型工作台' : 'Open Model studio'}
          </button>
        </div>
      </SpotlightCard>
    );
  }
  if (!plan) {
    return (
      <div className="text-sm py-16 text-center" style={{ color: 'var(--muted)' }}>
        {zh ? '正在给每一次预订尝试打分…' : 'Scoring every booking attempt…'}
      </div>
    );
  }

  const s = plan.summary;
  const cur = plan.values?.source === 'data' ? workspace?.currency || 'USD' : 'USD';
  const curve = (s.profit_curve || []).map((c: any) => ({ x: c.contacts, y: c.expected_gain }));
  const econ = plan.economics;

  return (
    <div className="page-in space-y-6">
      <PageHeader
        eyebrow={zh ? '步骤 1 · 预测 → 决策' : 'Step 1 · Predict → decide'}
        title={zh ? '今日挽回名单' : 'Win-back list'}
        subtitle={
          zh ? (
            <>
              {fmtInt(s.candidates)} 次预订没有完成，模型认为其中 <b style={{ color: 'var(--ink)' }}>{fmtInt(s.contacts)}</b> 次值得追回。每个人都算出购买概率，再按成本和收益决定怎么跟进。
            </>
          ) : (
            <>
              {fmtInt(s.candidates)} booking attempts were not completed; <b style={{ color: 'var(--ink)' }}>{fmtInt(s.contacts)}</b> are worth winning back. Each gets a booking chance, and code picks the follow-up that earns the most after cost.
            </>
          )
        }
        actions={
          <button type="button" onClick={runAgent} disabled={agentBusy} className="btn-primary inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold cursor-pointer disabled:opacity-50">
            {agentBusy ? <Sparkles className="w-4 h-4 animate-spin" /> : <Bot className="w-4 h-4" />}
            {zh ? 'AI 写简报和跟进文案' : 'AI: brief the team & draft messages'}
          </button>
        }
      >
        <div className="flex flex-wrap gap-2 pt-1 text-[11.5px]">
          <span className="pill" style={{ backgroundColor: 'var(--surface-2)', color: 'var(--muted)' }}>
            {zh ? '数据' : 'Data'} · {plan.dataset.name} · {zh ? `约 ${s.days} 天` : `~${s.days} days`}
          </span>
          <span className="pill" style={{ backgroundColor: 'var(--surface-2)', color: 'var(--muted)' }}>
            {zh ? '模型' : 'Model'} · {plan.model.version_tag} · AUC {Number(plan.model.holdout_auc).toFixed(3)}
          </span>
          {plan.in_sample && (
            <span className="pill" style={{ backgroundColor: 'var(--warn-soft)', color: 'var(--warn)' }}>
              {zh ? '在训练数据上打分，概率略偏乐观' : 'Scored on the training data — slightly optimistic'}
            </span>
          )}
          {plan.dataset.simulated && (
            <span className="pill" style={{ backgroundColor: 'var(--bad-soft)', color: 'var(--bad)' }}>
              {zh ? '模拟数据，不是真实预订' : 'Simulated data — not real bookings'}
            </span>
          )}
        </div>
      </PageHeader>

      {/* Today's plan in one line */}
      <div className="rounded-[20px] border px-5 py-4 flex flex-wrap items-center justify-between gap-3" style={{ background: 'var(--grad-soft)', borderColor: 'rgba(52, 86, 243, 0.16)' }}>
        <div className="space-y-1">
          <div className="text-sm font-bold" style={{ color: 'var(--accent-d)' }}>
            {zh ? '今天的跟进计划' : "Today's follow-up plan"}
          </div>
          <div className="flex flex-wrap gap-x-5 gap-y-1 text-[13px]">
            {ACTION_ORDER.map((a) => (
              <span key={a} className="flex items-center gap-1.5">
                <i className="w-2 h-2 rounded-full inline-block" style={{ backgroundColor: ACTION_COLOR[a] }} />
                {actionLabel(a, zh)} <b className="font-num">{fmtInt(s.by_action[a].per_day)}</b>
                {zh ? ' 人/天' : '/day'}
              </span>
            ))}
          </div>
        </div>
        <div className="text-right">
          <div className="text-[12px]" style={{ color: 'var(--muted)' }}>
            {zh ? '预计每天' : 'Expected per day'}
          </div>
          <div className="font-display text-xl font-bold font-num">
            +{Number(s.expected_bookings_per_day).toFixed(0)} {zh ? '单' : 'bookings'} · +{fmtCurrency(s.expected_gain / Math.max(1, s.days), cur)}
          </div>
        </div>
      </div>

      {/* KPI tiles */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          icon={<Users className="w-4 h-4" />}
          label={zh ? '值得跟进的尝试' : 'Worth a follow-up'}
          value={fmtInt(s.contacts)}
          sub={zh ? `其余 ${fmtInt(s.no_action)} 次不值得花钱` : `${fmtInt(s.no_action)} not worth the cost`}
          pill={{ text: zh ? `每天 ${fmtInt(s.contacts_per_day)}` : `${fmtInt(s.contacts_per_day)}/day`, tone: 'info' }}
        />
        <StatCard
          icon={<RotateCcw className="w-4 h-4" />}
          label={zh ? '预计挽回订单' : 'Bookings expected back'}
          value={fmtInt(s.expected_bookings)}
          sub={zh ? `收入约 ${fmtCurrency(s.expected_revenue, cur)}` : `revenue ≈ ${fmtCurrency(s.expected_revenue, cur)}`}
        />
        <StatCard
          icon={<Banknote className="w-4 h-4" />}
          label={zh ? '扣除成本后的预计利润' : 'Expected profit after costs'}
          value={fmtCurrency(s.expected_gain, cur)}
          sub={zh ? `约每月 ${fmtCurrency(s.expected_gain_per_month, cur)} · 成本 ${fmtCurrency(s.expected_cost, cur)}` : `≈ ${fmtCurrency(s.expected_gain_per_month, cur)}/month · cost ${fmtCurrency(s.expected_cost, cur)}`}
        />
        <StatCard
          icon={<TrendingUp className="w-4 h-4" />}
          label={zh ? '投入产出比' : 'Return on follow-up cost'}
          value={s.roi == null ? '—' : `${s.roi.toFixed(1)}×`}
          sub={
            plan.values.source === 'assumption'
              ? zh
                ? `按每单 ${fmtCurrency(plan.values.booking_value)}、毛利 ${plan.values.margin_pct}% 估算`
                : `${fmtCurrency(plan.values.booking_value)}/booking, ${plan.values.margin_pct}% margin assumed`
              : zh
                ? '按数据里的票价计算'
                : 'Uses booking values from the data'
          }
          pill={s.roi != null && s.roi >= 1 ? { text: zh ? '回本' : 'pays off', tone: 'good' } : undefined}
        />
      </div>

      {/* Action cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {ACTION_ORDER.map((a) => {
          const v = s.by_action[a];
          const cfg = econ.actions[a];
          const on = filter === a;
          const Icon = ACTION_ICON[a];
          return (
            <SpotlightCard
              key={a}
              interactive
              className="p-5 space-y-3"
              style={on ? { boxShadow: `inset 0 0 0 2px ${ACTION_COLOR[a]}, var(--card-hover-shadow)` } : undefined}
              onClick={() => {
                setFilter(on ? null : a);
                setStart(0);
              }}
            >
              <div className="flex items-start justify-between gap-2">
                <span className="flex items-center gap-3">
                  <span className="icon-chip w-10 h-10" style={{ backgroundColor: ACTION_SOFT[a], color: ACTION_COLOR[a] }}>
                    <Icon className="w-5 h-5" />
                  </span>
                  <span>
                    <span className="block font-display font-bold text-[15px]">{actionLabel(a, zh)}</span>
                    <span className="block text-[12px]" style={{ color: 'var(--muted)' }}>
                      {actionHint(a, zh)}
                    </span>
                  </span>
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <div className="text-[11.5px]" style={{ color: 'var(--muted)' }}>{zh ? '人数' : 'Attempts'}</div>
                  <div className="font-num font-bold text-lg leading-tight">{fmtInt(v.contacts)}</div>
                  <div className="text-[11.5px] font-num" style={{ color: 'var(--subtle)' }}>{zh ? `每天 ${v.per_day}` : `${v.per_day}/day`}</div>
                </div>
                <div>
                  <div className="text-[11.5px]" style={{ color: 'var(--muted)' }}>{zh ? '平均概率' : 'Avg chance'}</div>
                  <div className="font-num font-bold text-lg leading-tight">{v.avg_chance == null ? '—' : fmtPct(v.avg_chance, 0)}</div>
                  <div className="text-[11.5px] font-num" style={{ color: 'var(--subtle)' }}>{v.min_chance == null ? '' : `≥ ${fmtPct(v.min_chance, 0)}`}</div>
                </div>
                <div>
                  <div className="text-[11.5px]" style={{ color: 'var(--muted)' }}>{zh ? '预计挽回' : 'Expected'}</div>
                  <div className="font-num font-bold text-lg leading-tight">{fmtInt(v.expected_bookings)}</div>
                  <div className="text-[11.5px] font-num" style={{ color: 'var(--good)' }}>+{fmtCurrency(v.expected_gain, cur)}</div>
                </div>
              </div>
              <div className="flex items-center justify-between gap-2 text-[11.5px] border-t pt-2.5" style={{ borderColor: 'var(--line)', color: 'var(--muted)' }}>
                <span>
                  {zh
                    ? `每次 $${cfg.cost.toFixed(2)} · 挽回 ${(cfg.effectiveness * 100).toFixed(0)}%${cfg.incentive ? ` · 让利 ${(cfg.incentive * 100).toFixed(0)}%` : ''}`
                    : `$${cfg.cost.toFixed(2)}/contact · wins back ${(cfg.effectiveness * 100).toFixed(0)}%${cfg.incentive ? ` · ${(cfg.incentive * 100).toFixed(0)}% incentive` : ''}`}
                </span>
                <span className="pill" style={{ backgroundColor: cfg.source === 'assumption' ? 'var(--warn-soft)' : 'var(--good-soft)', color: cfg.source === 'assumption' ? 'var(--warn)' : 'var(--good)' }}>
                  {cfg.source === 'assumption' ? (zh ? '假设' : 'assumed') : zh ? '实测' : 'measured'}
                </span>
              </div>
            </SpotlightCard>
          );
        })}
      </div>

      {/* AI briefing */}
      {agent && (
        <SpotlightCard className="p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-base font-bold flex items-center gap-2">
              <Bot className="w-4 h-4" />
              {zh ? '给团队的简报' : 'Briefing for the team'}
            </h3>
            <span
              className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
              style={{ backgroundColor: agent.mode === 'live_llm' ? 'var(--accent-soft)' : 'var(--surface-2)', color: agent.mode === 'live_llm' ? 'var(--accent)' : 'var(--muted)' }}
            >
              {agent.mode === 'live_llm' ? `AI · ${agent.provider}/${agent.model}` : zh ? '规则模板 · 未使用 AI' : 'Rule-based · no AI used'}
            </span>
          </div>
          <p className="text-sm leading-relaxed">{agent.briefing}</p>
          {agent.risks?.length > 0 && (
            <ul className="text-xs list-disc pl-5 space-y-0.5" style={{ color: 'var(--warn)' }}>
              {agent.risks.map((r: string, i: number) => (
                <li key={i}>{r}</li>
              ))}
            </ul>
          )}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {ACTION_ORDER.map((a) => {
              const m = agent.messages?.[a];
              if (!m) return null;
              return (
                <div key={a} className="rounded-xl border p-3 space-y-1.5 text-xs" style={{ borderColor: 'var(--line)' }}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold" style={{ color: ACTION_COLOR[a] }}>
                      {actionLabel(a, zh)}
                    </span>
                    <button
                      type="button"
                      className="btn-ghost rounded-md p-1 cursor-pointer"
                      title={zh ? '复制' : 'Copy'}
                      onClick={() => navigator.clipboard?.writeText(`${m.subject}\n\n${m.body}`).then(() => showToast(zh ? '已复制' : 'Copied'))}
                    >
                      <Copy className="w-3 h-3" />
                    </button>
                  </div>
                  <div className="font-semibold">{m.subject}</div>
                  <div className="leading-relaxed whitespace-pre-line" style={{ color: 'var(--muted)' }}>
                    {m.body}
                  </div>
                </div>
              );
            })}
          </div>
          <button type="button" onClick={() => setShowTrace((v) => !v)} className="text-[11px] underline cursor-pointer" style={{ color: 'var(--muted)' }}>
            {showTrace ? (zh ? '隐藏工具调用记录' : 'Hide tool calls') : zh ? `查看工具调用记录（${agent.tools_used.length} 个工具）` : `Show tool calls (${agent.tools_used.length} tools)`}
          </button>
          {showTrace && (
            <pre className="text-[11px] rounded-xl p-3 overflow-x-auto whitespace-pre-wrap" style={{ backgroundColor: 'var(--surface-2)' }}>
              {agent.trace}
            </pre>
          )}
        </SpotlightCard>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Campaign */}
        <SpotlightCard className="lg:col-span-5 p-6 space-y-3">
          <h3 className="font-display text-base font-bold flex items-center gap-2">
            <Target className="w-4 h-4" />
            {zh ? '把名单变成一次挽回活动' : 'Turn the list into a campaign'}
          </h3>
          <p className="text-xs leading-relaxed" style={{ color: 'var(--muted)' }}>
            {zh
              ? `系统会随机留出 ${(econ.holdout_pct * 100).toFixed(0)}% 的人不联系。活动结束后比较"联系了的人"和"没联系的人"的预订率，就能证明跟进到底多带来了多少订单。`
              : `A random ${(econ.holdout_pct * 100).toFixed(0)}% are held out and not contacted. After the campaign, comparing their booking rate with the contacted group shows how many bookings the follow-up really added.`}
          </p>
          <input
            value={campName}
            onChange={(e) => setCampName(e.target.value)}
            placeholder={zh ? '活动名称（可选）' : 'Campaign name (optional)'}
            className="w-full rounded-lg border px-3 py-2 text-xs"
            style={{ borderColor: 'var(--line)', backgroundColor: 'var(--surface-solid)', color: 'var(--ink)' }}
          />
          {filter && (
            <label className="flex items-center gap-2 text-xs cursor-pointer">
              <input type="checkbox" checked={campOnlyFilter} onChange={(e) => setCampOnlyFilter(e.target.checked)} />
              {zh ? `只包括「${actionLabel(filter, zh)}」这一组` : `Only the "${actionLabel(filter, zh)}" group`}
            </label>
          )}
          {agent && (
            <div className="text-[11px]" style={{ color: 'var(--muted)' }}>
              {zh ? '会附上上面的跟进文案。' : 'The messages above are attached to the list.'}
            </div>
          )}
          <div className="flex flex-wrap gap-2 text-xs">
            <button
              type="button"
              onClick={() => createCampaign(false)}
              disabled={busy === 'camp'}
              className="btn-ghost flex items-center gap-1.5 rounded-lg px-3 py-2 font-semibold cursor-pointer disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              {zh ? '提交负责人审批' : 'Submit for approval'}
            </button>
            {canApprove && (
              <button
                type="button"
                onClick={() => createCampaign(true)}
                disabled={busy === 'camp'}
                className="btn-primary flex items-center gap-1.5 rounded-lg px-3 py-2 font-semibold cursor-pointer disabled:opacity-50"
              >
                <Play className="w-3.5 h-3.5" />
                {zh ? '批准并开始' : 'Approve & start'}
              </button>
            )}
          </div>
        </SpotlightCard>

        {/* Profit curve */}
        <SpotlightCard className="lg:col-span-7 p-6 space-y-2">
          <h3 className="font-display text-base font-bold">{zh ? '联系多少人最划算？' : 'How many should we contact?'}</h3>
          <p className="text-xs" style={{ color: 'var(--muted)' }}>
            {zh
              ? '按预期收益从高到低依次联系，累计利润的变化。曲线越往后越平：最后那些人几乎不赚钱，所以名单到收益为零就停。'
              : 'Cumulative expected profit when contacting attempts in order of expected gain. The curve flattens: the last ones barely pay, so the list stops where the gain reaches zero.'}
          </p>
          {curve.length > 1 && (
            <LineChart
              ariaLabel={zh ? '利润随联系人数变化' : 'Expected profit by number contacted'}
              series={[{ points: [{ x: 0, y: 0 }, ...curve], color: 'var(--accent)', label: zh ? '累计预期利润' : 'Cumulative expected profit' }]}
              xFormat={(v) => fmtInt(v)}
              yFormat={(v) => fmtCurrency(v, cur)}
            />
          )}
        </SpotlightCard>
      </div>

      {/* The list */}
      <SpotlightCard className="p-6 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-base font-bold">
            {zh ? '跟进名单（按预期收益排序）' : 'Follow-up list (ranked by expected gain)'}
            {filter && <span className="ml-2 text-xs font-normal" style={{ color: ACTION_COLOR[filter as keyof typeof ACTION_COLOR] }}>· {actionLabel(filter, zh)}</span>}
          </h3>
          <div className="flex items-center gap-2 text-xs">
            <button type="button" disabled={start === 0} onClick={() => setStart(Math.max(0, start - PAGE))} className="btn-ghost rounded-md px-2 py-1 cursor-pointer disabled:opacity-40">
              ←
            </button>
            <span className="font-num" style={{ color: 'var(--muted)' }}>
              {fmtInt(start + 1)}–{fmtInt(Math.min(start + PAGE, plan.total_rows))} / {fmtInt(plan.total_rows)}
            </span>
            <button type="button" disabled={start + PAGE >= plan.total_rows} onClick={() => setStart(start + PAGE)} className="btn-ghost rounded-md px-2 py-1 cursor-pointer disabled:opacity-40">
              →
            </button>
          </div>
        </div>
        <div className="overflow-x-auto rounded-xl border" style={{ borderColor: 'var(--line)' }}>
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b text-left" style={{ borderColor: 'var(--line)', color: 'var(--muted)', backgroundColor: 'var(--surface-2)' }}>
                <th className="py-2 px-3">#</th>
                <th className="py-2 px-3">{zh ? '预订尝试' : 'Attempt'}</th>
                <th className="py-2 px-3">{zh ? '购买概率' : 'Booking chance'}</th>
                <th className="py-2 px-3">{zh ? '主要原因（与普通尝试相比）' : 'Main reasons (vs a typical attempt)'}</th>
                <th className="py-2 px-3">{zh ? '跟进方式' : 'Follow-up'}</th>
                <th className="py-2 px-3 text-right">{zh ? '预期收益' : 'Expected gain'}</th>
              </tr>
            </thead>
            <tbody>
              {plan.rows.map((r: any) => (
                <tr
                  key={r.idx}
                  onClick={() => openAttempt(r.idx)}
                  className="border-b last:border-0 cursor-pointer hover:bg-[var(--surface-2)]"
                  style={{ borderColor: 'var(--line)' }}
                  title={zh ? '点击查看原因和模拟' : 'Click for reasons and what-if'}
                >
                  <td className="py-2 px-3 font-num" style={{ color: 'var(--muted)' }}>
                    {r.rank}
                  </td>
                  <td className="py-2 px-3 whitespace-nowrap">
                    <div className="font-semibold">
                      #{r.idx} · {r.attempt.route}
                    </div>
                    <div style={{ color: 'var(--muted)' }}>
                      {r.attempt.market} · {r.attempt.channel === 'Mobile' ? (zh ? '手机' : 'mobile') : zh ? '网页' : 'web'} · {zh ? `提前 ${r.attempt.lead} 天` : `${r.attempt.lead} d ahead`}
                    </div>
                  </td>
                  <td className="py-2 px-3">
                    <ChanceBar value={r.chance} color={ACTION_COLOR[r.action as keyof typeof ACTION_COLOR]} />
                  </td>
                  <td className="py-2 px-3">
                    <Reasons reasons={r.reasons} zh={zh} />
                  </td>
                  <td className="py-2 px-3 whitespace-nowrap font-semibold" style={{ color: ACTION_COLOR[r.action as keyof typeof ACTION_COLOR] }}>
                    {actionLabel(r.action, zh)}
                  </td>
                  <td className="py-2 px-3 text-right font-num">${Number(r.expected_gain).toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-[11px]" style={{ color: 'var(--muted)' }}>
          {zh
            ? `"购买概率"＝和这次很像的预订尝试里，最后真的出票的比例（普通尝试约 ${fmtPct(plan.typical_chance, 0)}）。原因后面的数字是它让概率高了或低了多少个百分点。`
            : `Booking chance = share of attempts like this one that ended in a booking (a typical attempt: ${fmtPct(plan.typical_chance, 0)}). The number after each reason is how many points it adds or removes.`}
        </p>
      </SpotlightCard>

      {/* Score a new file */}
      <SpotlightCard className="p-6 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-base font-bold flex items-center gap-2">
            <FileUp className="w-4 h-4" />
            {zh ? '给新的未完成预订打分' : 'Score new open attempts'}
          </h3>
          <div className="flex flex-wrap gap-2 text-xs">
            <label className="btn-ghost flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold cursor-pointer">
              <FileUp className="w-3.5 h-3.5" />
              {zh ? '上传 CSV' : 'Upload CSV'}
              <input type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => scoreFile(e.target.files?.[0] || null)} />
            </label>
            <button type="button" onClick={() => scoreFile(null, true)} disabled={busy === 'score'} className="btn-ghost rounded-lg px-3 py-1.5 font-semibold cursor-pointer disabled:opacity-50">
              {zh ? '用示例文件试试' : 'Try the sample file'}
            </button>
            {scored && (
              <button type="button" onClick={exportScored} className="btn-primary flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold cursor-pointer">
                <Download className="w-3.5 h-3.5" />
                {zh ? '下载打分结果' : 'Download scored list'}
              </button>
            )}
          </div>
        </div>
        <p className="text-xs" style={{ color: 'var(--muted)' }}>
          {zh
            ? '这是实际使用的方式：把今天还没完成的预订尝试（同样的列，不需要 booking_complete）导出上传，马上得到每个人的概率、原因和跟进方式。'
            : 'This is how it is used day to day: export today’s unfinished attempts (same columns, no booking_complete needed) and get each one’s chance, reasons and follow-up at once.'}
        </p>
        {scored && (
          <>
            <div className="flex flex-wrap gap-3 text-xs">
              <span className="rounded-md border px-2 py-1" style={{ borderColor: 'var(--line)' }}>
                {scored.file}: {fmtInt(scored.usable_rows)} / {fmtInt(scored.total_rows)} {zh ? '行可用' : 'rows usable'}
              </span>
              <span className="rounded-md border px-2 py-1" style={{ borderColor: 'var(--line)' }}>
                {zh ? '平均概率' : 'Avg chance'} {fmtPct(scored.mean_chance, 1)}
              </span>
              <span className="rounded-md border px-2 py-1" style={{ borderColor: 'var(--line)' }}>
                {zh ? '值得跟进' : 'Worth a follow-up'} {fmtInt(scored.plan.contacts)} · {ACTION_ORDER.map((a) => `${actionLabel(a, zh)} ${scored.plan.by_action[a].contacts}`).join(' · ')}
              </span>
              <span className="rounded-md border px-2 py-1" style={{ borderColor: 'var(--line)' }}>
                {zh ? '预计挽回' : 'Expected back'} {scored.plan.expected_bookings} · {fmtCurrency(scored.plan.expected_gain)}
              </span>
              {scored.quality?.auc != null && (
                <span className="rounded-md px-2 py-1" style={{ backgroundColor: 'var(--good-soft)', color: 'var(--good)' }}>
                  {zh ? '文件带有结果：AUC' : 'File has outcomes: AUC'} {scored.quality.auc.toFixed(3)}
                </span>
              )}
            </div>
            <div className="overflow-x-auto rounded-xl border" style={{ borderColor: 'var(--line)' }}>
              <table className="w-full text-xs">
                <tbody>
                  {scored.rows.slice(0, 15).map((r: any) => (
                    <tr key={r.idx} className="border-b last:border-0" style={{ borderColor: 'var(--line)' }}>
                      <td className="py-1.5 px-3 font-num" style={{ color: 'var(--muted)' }}>
                        {r.rank}
                      </td>
                      <td className="py-1.5 px-3 whitespace-nowrap">
                        {zh ? '第' : 'Row'} {r.idx + 1} · {r.attempt.route} · {r.attempt.market}
                      </td>
                      <td className="py-1.5 px-3">
                        <ChanceBar value={r.chance} color={ACTION_COLOR[r.action as keyof typeof ACTION_COLOR]} />
                      </td>
                      <td className="py-1.5 px-3">
                        <Reasons reasons={r.reasons} zh={zh} />
                      </td>
                      <td className="py-1.5 px-3 whitespace-nowrap font-semibold" style={{ color: ACTION_COLOR[r.action as keyof typeof ACTION_COLOR] }}>
                        {actionLabel(r.action, zh)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </SpotlightCard>
    </div>
  );
};
