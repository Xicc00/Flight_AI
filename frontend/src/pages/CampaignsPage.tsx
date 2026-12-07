import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Download, FlaskConical, GraduationCap, Save, XCircle } from 'lucide-react';
import { apiFetch, apiFetchText } from '../api/client';
import { SpotlightCard } from '../components/MotionPrimitives';
import { useApp } from '../context/AppContext';
import { fmtCurrency, fmtInt, fmtPct, fmtPval } from '../utils/format';
import { ACTION_COLOR, ACTION_ORDER, actionLabel, pts } from '../utils/winback';

const VERDICT: Record<string, { en: string; zh: string; color: string; bg: string }> = {
  worked: { en: 'Worked', zh: '有效', color: 'var(--good)', bg: 'var(--good-soft)' },
  hurt: { en: 'Hurt', zh: '有害', color: 'var(--bad)', bg: 'var(--bad-soft)' },
  no_clear_effect: { en: 'No clear effect', zh: '效果不明显', color: 'var(--warn)', bg: 'var(--warn-soft)' },
  too_small: { en: 'Hold-out too small', zh: '对照组太小', color: 'var(--muted)', bg: 'var(--surface-2)' },
  no_holdout: { en: 'No hold-out', zh: '没有对照组', color: 'var(--muted)', bg: 'var(--surface-2)' },
};

const STATUS_COLOR: Record<string, string> = {
  'Pending approval': 'var(--warn)',
  Running: 'var(--accent)',
  Finished: 'var(--good)',
  Rejected: 'var(--bad)',
};

const inputCls = 'w-full rounded-lg border px-2 py-1.5 text-xs font-num';
const inputStyle = { borderColor: 'var(--line)', backgroundColor: 'var(--surface-solid)', color: 'var(--ink)' };

export const CampaignsPage: React.FC = () => {
  const { lang, showToast, workspace, dataVersion } = useApp();
  const zh = lang === 'zh';
  const isAdmin = workspace?.role === 'admin';
  const canApprove = workspace?.role === 'approver' || isAdmin;
  const [camps, setCamps] = useState<any[]>([]);
  const [econ, setEcon] = useState<any>(null);
  const [draft, setDraft] = useState<any>(null);
  const [forms, setForms] = useState<Record<number, Record<string, { cb: string; hb: string }>>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [c, s] = await Promise.all([apiFetch<any[]>('/api/actions/campaigns'), apiFetch('/api/actions/settings')]);
      setCamps(c);
      setEcon(s.economics);
      setDraft(JSON.parse(JSON.stringify(s.economics)));
    } catch (e: any) {
      showToast(e.message || 'Failed to load campaigns');
    }
  }, [showToast]);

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

  const saveEcon = () =>
    run('econ', async () => {
      const body = {
        call_capacity: Number(draft.call_capacity),
        holdout_pct: Number(draft.holdout_pct),
        actions: Object.fromEntries(
          ACTION_ORDER.map((a) => [a, { cost: Number(draft.actions[a].cost), effectiveness: Number(draft.actions[a].effectiveness), incentive: Number(draft.actions[a].incentive) }])
        ),
      };
      await apiFetch('/api/actions/settings', { method: 'PATCH', body: JSON.stringify(body) });
      await load();
      showToast(zh ? '已保存：挽回名单会按新的假设重新计算' : 'Saved: the win-back list now uses these assumptions');
    });

  const decide = (c: any, decision: 'approve' | 'reject') =>
    run(`d${c.id}`, async () => {
      const note = decision === 'reject' ? window.prompt(zh ? '拒绝理由：' : 'Reason for rejecting:') || '' : '';
      await apiFetch(`/api/actions/campaigns/${c.id}/approve`, { method: 'POST', body: JSON.stringify({ decision, note }) });
      await load();
      showToast(decision === 'approve' ? (zh ? `${c.code} 已批准，开始执行` : `${c.code} approved and running`) : zh ? `${c.code} 已拒绝` : `${c.code} rejected`);
    });

  const submitResults = (c: any) =>
    run(`r${c.id}`, async () => {
      const f = forms[c.id] || {};
      const results: Record<string, any> = {};
      for (const a of ACTION_ORDER) {
        const v = f[a];
        if (!v || v.cb === '' || v.hb === '') continue;
        results[a] = { contacted_booked: Number(v.cb), holdout_booked: Number(v.hb) };
      }
      await apiFetch(`/api/actions/campaigns/${c.id}/results`, { method: 'POST', body: JSON.stringify({ results }) });
      await load();
      showToast(zh ? `${c.code} 的结果已记录` : `${c.code} results recorded`);
    });

  const learn = (c: any) =>
    run(`l${c.id}`, async () => {
      const res = await apiFetch(`/api/actions/campaigns/${c.id}/apply-learning`, { method: 'POST' });
      await load();
      showToast((zh ? '已更新挽回比例：' : 'Win-back rates updated: ') + res.changed.join('; '));
    });

  const exportCsv = async (c: any) =>
    run(`e${c.id}`, async () => {
      const text = await apiFetchText(`/api/actions/campaigns/${c.id}/export.csv`);
      const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `${c.code}-follow-up-list.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
    });

  const setForm = (cid: number, a: string, k: 'cb' | 'hb', v: string) =>
    setForms((prev) => ({ ...prev, [cid]: { ...(prev[cid] || {}), [a]: { ...((prev[cid] || {})[a] || { cb: '', hb: '' }), [k]: v.replace(/\D/g, '') } } }));

  return (
    <div className="space-y-6">
      <SpotlightCard className="p-6 space-y-2">
        <span className="text-xs font-medium" style={{ color: 'var(--muted)' }}>
          {zh ? '步骤 3 · 执行与验证' : 'Step 3 · Act & prove'}
        </span>
        <h2 className="font-display text-xl font-extrabold">{zh ? '跟进真的多带来订单了吗？' : 'Did the follow-up really bring more bookings?'}</h2>
        <p className="text-sm leading-relaxed" style={{ color: 'var(--muted)' }}>
          {zh
            ? '每次活动都会随机留出一小部分人不联系（对照组）。活动结束后，比较"联系了的人"和"没联系的人"的出票率：差值才是跟进真正带来的效果。测出来的挽回比例可以替换掉一开始的假设，下次的名单就更准。'
            : 'Every campaign holds out a random few who are not contacted. Afterwards, the booking rate of the contacted group minus that of the hold-out is the real effect of the follow-up. The measured win-back rates can replace the starting assumptions, so the next list is more accurate.'}
        </p>
      </SpotlightCard>

      {/* Assumptions */}
      {draft && (
        <SpotlightCard className="p-6 space-y-3">
          <h3 className="font-display text-base font-bold">{zh ? '跟进的成本与效果（名单按这些计算）' : 'Follow-up costs and effects (the list is built from these)'}</h3>
          <div className="overflow-x-auto rounded-xl border" style={{ borderColor: 'var(--line)' }}>
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left border-b" style={{ borderColor: 'var(--line)', color: 'var(--muted)', backgroundColor: 'var(--surface-2)' }}>
                  <th className="py-2 px-3">{zh ? '方式' : 'Follow-up'}</th>
                  <th className="py-2 px-3">{zh ? '每次成本（$）' : 'Cost per contact ($)'}</th>
                  <th className="py-2 px-3">{zh ? '挽回购买意向的比例（0–1）' : 'Share of buying intent won back (0–1)'}</th>
                  <th className="py-2 px-3">{zh ? '成交时让利（占票价，0–0.5）' : 'Incentive on booking (share of fare, 0–0.5)'}</th>
                  <th className="py-2 px-3">{zh ? '来源' : 'Source'}</th>
                </tr>
              </thead>
              <tbody>
                {ACTION_ORDER.map((a) => (
                  <tr key={a} className="border-b last:border-0" style={{ borderColor: 'var(--line)' }}>
                    <td className="py-2 px-3 font-semibold" style={{ color: ACTION_COLOR[a] }}>
                      {actionLabel(a, zh)}
                    </td>
                    {(['cost', 'effectiveness', 'incentive'] as const).map((k) => (
                      <td key={k} className="py-2 px-3">
                        <input
                          type="number"
                          step={k === 'cost' ? 0.05 : 0.01}
                          min={0}
                          disabled={!isAdmin}
                          value={draft.actions[a][k]}
                          onChange={(e) => setDraft((d: any) => ({ ...d, actions: { ...d.actions, [a]: { ...d.actions[a], [k]: e.target.value } } }))}
                          className={inputCls}
                          style={inputStyle}
                        />
                      </td>
                    ))}
                    <td className="py-2 px-3" style={{ color: econ.actions[a].source === 'assumption' ? 'var(--warn)' : 'var(--good)' }}>
                      {econ.actions[a].source === 'assumption' ? (zh ? '假设值' : 'assumption') : econ.actions[a].source}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-end gap-3 text-xs">
            <label className="space-y-1 w-40">
              <span style={{ color: 'var(--muted)' }}>{zh ? '客服每天最多打几通' : 'Agent calls per day (max)'}</span>
              <input type="number" min={0} disabled={!isAdmin} value={draft.call_capacity} onChange={(e) => setDraft((d: any) => ({ ...d, call_capacity: e.target.value }))} className={inputCls} style={inputStyle} />
            </label>
            <label className="space-y-1 w-40">
              <span style={{ color: 'var(--muted)' }}>{zh ? '对照组比例（0.05–0.5）' : 'Hold-out share (0.05–0.5)'}</span>
              <input type="number" step={0.01} min={0.05} max={0.5} disabled={!isAdmin} value={draft.holdout_pct} onChange={(e) => setDraft((d: any) => ({ ...d, holdout_pct: e.target.value }))} className={inputCls} style={inputStyle} />
            </label>
            {isAdmin ? (
              <button type="button" onClick={saveEcon} disabled={busy === 'econ'} className="flex items-center gap-1.5 rounded-lg border px-3 py-2 font-semibold cursor-pointer disabled:opacity-50" style={{ borderColor: 'var(--line)' }}>
                <Save className="w-3.5 h-3.5" />
                {zh ? '保存' : 'Save'}
              </button>
            ) : (
              <span style={{ color: 'var(--muted)' }}>{zh ? '只有管理员可以修改。' : 'Only an Admin can change these.'}</span>
            )}
          </div>
        </SpotlightCard>
      )}

      {/* Campaigns */}
      {camps.length === 0 && (
        <SpotlightCard className="p-6 text-sm" style={{ color: 'var(--muted)' }}>
          {zh ? '还没有活动。在「今日挽回名单」页面创建第一个。' : 'No campaigns yet. Create one from the Win-back list.'}
        </SpotlightCard>
      )}
      {camps.map((c) => {
        const m = c.measured;
        const f = forms[c.id] || {};
        return (
          <SpotlightCard key={c.id} className="p-6 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-num font-extrabold">{c.code}</span>
                  <span className="font-semibold">{c.name}</span>
                  <span className="rounded-full border px-2 py-0.5 text-[11px] font-semibold" style={{ borderColor: STATUS_COLOR[c.status], color: STATUS_COLOR[c.status] }}>
                    {zh ? ({ 'Pending approval': '待审批', Running: '执行中', Finished: '已完成', Rejected: '已拒绝' } as Record<string, string>)[c.status] || c.status : c.status}
                  </span>
                  {c.is_demo && (
                    <span className="rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ backgroundColor: 'var(--warn-soft)', color: 'var(--warn)' }}>
                      {zh ? '示例 · 模拟结果' : 'Example · simulated results'}
                    </span>
                  )}
                </div>
                <div className="text-xs" style={{ color: 'var(--muted)' }}>
                  {zh ? '联系' : 'Contact'} {fmtInt(c.summary.contacts)} · {zh ? '对照组' : 'hold-out'} {fmtInt(c.summary.holdout)} · {zh ? '预计挽回' : 'expected'} {Number(c.summary.expected_bookings || 0).toFixed(0)}{' '}
                  {zh ? '单' : 'bookings'} · {c.created_by_name}
                  {c.approved_by_name && ` · ${zh ? '批准' : 'approved by'} ${c.approved_by_name}`}
                </div>
                {c.note && (
                  <div className="text-xs" style={{ color: 'var(--warn)' }}>
                    {c.note}
                  </div>
                )}
              </div>
              <div className="flex flex-wrap gap-2 text-xs">
                {c.status === 'Pending approval' && canApprove && (
                  <>
                    <button type="button" onClick={() => decide(c, 'approve')} className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold cursor-pointer" style={{ backgroundColor: 'var(--signal)', color: 'var(--signal-ink)' }}>
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {zh ? '批准' : 'Approve'}
                    </button>
                    <button type="button" onClick={() => decide(c, 'reject')} className="flex items-center gap-1.5 rounded-lg border px-3 py-1.5 font-semibold cursor-pointer" style={{ borderColor: 'var(--line)' }}>
                      <XCircle className="w-3.5 h-3.5" />
                      {zh ? '拒绝' : 'Reject'}
                    </button>
                  </>
                )}
                {c.has_list && (
                  <button type="button" onClick={() => exportCsv(c)} className="flex items-center gap-1.5 rounded-lg border px-3 py-1.5 font-semibold cursor-pointer" style={{ borderColor: 'var(--line)' }}>
                    <Download className="w-3.5 h-3.5" />
                    {zh ? '下载名单（含对照组和文案）' : 'Download list (with hold-out & messages)'}
                  </button>
                )}
                {m && isAdmin && !c.is_demo && (
                  <button type="button" onClick={() => learn(c)} className="flex items-center gap-1.5 rounded-lg border px-3 py-1.5 font-semibold cursor-pointer" style={{ borderColor: 'var(--line)' }}>
                    <GraduationCap className="w-3.5 h-3.5" />
                    {zh ? '用实测比例替换假设' : 'Use measured rates'}
                  </button>
                )}
              </div>
            </div>

            {/* Plan per action */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {ACTION_ORDER.map((a) => {
                const p = c.summary.by_action?.[a];
                const r = m?.by_action?.[a];
                const v = r ? VERDICT[r.verdict] : null;
                return (
                  <div key={a} className="rounded-xl border p-3 space-y-2 text-xs" style={{ borderColor: 'var(--line)' }}>
                    <div className="flex items-center justify-between">
                      <span className="font-semibold" style={{ color: ACTION_COLOR[a] }}>
                        {actionLabel(a, zh)}
                      </span>
                      {v && (
                        <span className="rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ backgroundColor: v.bg, color: v.color }}>
                          {zh ? v.zh : v.en}
                        </span>
                      )}
                    </div>
                    <div style={{ color: 'var(--muted)' }}>
                      {zh ? '联系' : 'Contact'} {fmtInt(p?.contacts)} · {zh ? '对照' : 'hold-out'} {fmtInt(p?.holdout)} · {zh ? '平均概率' : 'avg chance'} {p?.avg_chance == null ? '—' : fmtPct(p.avg_chance, 0)}
                    </div>
                    {r ? (
                      <div className="space-y-1">
                        <div className="flex justify-between">
                          <span>{zh ? '联系后出票' : 'Booked after contact'}</span>
                          <span className="font-num font-semibold">
                            {fmtPct(r.contacted_rate)} ({r.contacted_booked}/{fmtInt(r.contacted)})
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span>{zh ? '对照组出票' : 'Booked in hold-out'}</span>
                          <span className="font-num font-semibold">
                            {r.holdout_rate == null ? '—' : `${fmtPct(r.holdout_rate)} (${r.holdout_booked}/${fmtInt(r.holdout)})`}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span>{zh ? '真实效果' : 'Real effect'}</span>
                          <span className="font-num font-semibold" style={{ color: (r.uplift || 0) > 0 ? 'var(--good)' : 'var(--bad)' }}>
                            {r.uplift == null ? '—' : `${pts(r.uplift)} ${zh ? '个点' : 'pts'}`} {r.p_value != null && `· ${fmtPval(r.p_value)}`}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span>{zh ? '多出的订单 · 利润' : 'Extra bookings · profit'}</span>
                          <span className="font-num font-semibold">
                            {r.incremental_bookings ?? '—'} · {fmtCurrency(r.incremental_profit)}
                          </span>
                        </div>
                        <div className="flex justify-between" style={{ color: 'var(--muted)' }}>
                          <span>{zh ? '挽回比例：假设 → 实测' : 'Win-back rate: assumed → measured'}</span>
                          <span className="font-num">
                            {fmtPct(r.assumed_effectiveness, 0)} → {r.measured_effectiveness == null ? '—' : fmtPct(r.measured_effectiveness, 0)}
                          </span>
                        </div>
                      </div>
                    ) : c.status === 'Running' && canApprove && (p?.contacts || 0) > 0 ? (
                      <div className="grid grid-cols-2 gap-2">
                        <label className="space-y-1">
                          <span style={{ color: 'var(--muted)' }}>{zh ? '联系组出票数' : 'Contacted who booked'}</span>
                          <input value={f[a]?.cb ?? ''} onChange={(e) => setForm(c.id, a, 'cb', e.target.value)} className={inputCls} style={inputStyle} />
                        </label>
                        <label className="space-y-1">
                          <span style={{ color: 'var(--muted)' }}>{zh ? '对照组出票数' : 'Hold-out who booked'}</span>
                          <input value={f[a]?.hb ?? ''} onChange={(e) => setForm(c.id, a, 'hb', e.target.value)} className={inputCls} style={inputStyle} />
                        </label>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>

            {c.status === 'Running' && canApprove && !m && (
              <button type="button" onClick={() => submitResults(c)} disabled={busy === `r${c.id}`} className="flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold cursor-pointer disabled:opacity-50" style={{ backgroundColor: 'var(--signal)', color: 'var(--signal-ink)' }}>
                <FlaskConical className="w-3.5 h-3.5" />
                {zh ? '记录结果并计算效果' : 'Record results and measure the effect'}
              </button>
            )}

            {m && (
              <div className="flex flex-wrap gap-3 text-xs rounded-xl px-3 py-2" style={{ backgroundColor: 'var(--surface-2)' }}>
                <span>
                  {zh ? '合计多出订单' : 'Total extra bookings'} <b className="font-num">{m.incremental_bookings}</b>
                </span>
                <span>
                  {zh ? '多出的利润' : 'Extra profit'} <b className="font-num">{fmtCurrency(m.incremental_profit)}</b>
                </span>
                <span>
                  {zh ? '成本' : 'Cost'} <b className="font-num">{fmtCurrency(m.cost)}</b>
                </span>
                <span>
                  {zh ? '投入产出比' : 'Return on cost'} <b className="font-num">{m.roi == null ? '—' : `${m.roi.toFixed(1)}×`}</b>
                </span>
              </div>
            )}
          </SpotlightCard>
        );
      })}
    </div>
  );
};
