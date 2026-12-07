import React, { useCallback, useEffect, useState } from 'react';
import { Gauge, RefreshCw, Search, SlidersHorizontal } from 'lucide-react';
import { apiFetch } from '../api/client';
import { DivergingBars } from '../components/Charts';
import { SpotlightCard } from '../components/MotionPrimitives';
import { useApp } from '../context/AppContext';
import { fmtInt, fmtPct } from '../utils/format';
import { ACTION_COLOR, actionLabel, bucketText, factorLabel, pts, reasonText } from '../utils/winback';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const field = 'w-full rounded-lg border px-2 py-1.5 text-xs font-num';
const fieldStyle = { borderColor: 'var(--line)', backgroundColor: 'var(--surface-solid)', color: 'var(--ink)' };

export const ExplainPage: React.FC = () => {
  const { lang, showToast, focusAttempt, dataVersion, workspace } = useApp();
  const zh = lang === 'zh';
  const [overview, setOverview] = useState<any>(null);
  const [examples, setExamples] = useState<any[]>([]);
  const [idxInput, setIdxInput] = useState<string>('');
  const [att, setAtt] = useState<any>(null);
  const [form, setForm] = useState<any>(null);
  const [whatIf, setWhatIf] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);

  const loadAttempt = useCallback(
    async (idx: number) => {
      try {
        const a = await apiFetch(`/api/predict/attempt/${idx}`);
        setAtt(a);
        setForm({ ...a.attempt });
        setWhatIf(null);
        setIdxInput(String(idx));
      } catch (e: any) {
        showToast(e.message || 'Attempt not found');
      }
    },
    [showToast]
  );

  useEffect(() => {
    (async () => {
      try {
        const [ov, ex] = await Promise.all([apiFetch('/api/predict/overview'), apiFetch<any[]>('/api/predict/examples')]);
        setOverview(ov);
        setExamples(ex);
        setError(null);
        const start = focusAttempt ?? (ex[0]?.idx as number | undefined);
        if (start != null) loadAttempt(start);
      } catch (e: any) {
        setError(e.message || 'Failed to load predictions');
      }
    })();
  }, [focusAttempt, dataVersion, workspace?.id, loadAttempt]);

  const runWhatIf = async () => {
    try {
      const res = await apiFetch('/api/predict/what-if', { method: 'POST', body: JSON.stringify({ attempt: form, base_idx: att?.idx }) });
      setWhatIf(res);
    } catch (e: any) {
      showToast(e.message || 'What-if failed');
    }
  };

  if (error) {
    return (
      <SpotlightCard className="p-6 text-sm" style={{ color: 'var(--muted)' }}>
        {error}
      </SpotlightCard>
    );
  }
  if (!overview) {
    return (
      <div className="text-sm py-16 text-center" style={{ color: 'var(--muted)' }}>
        {zh ? '正在计算…' : 'Calculating…'}
      </div>
    );
  }

  const EXAMPLE_LABELS: Record<string, string> = {
    likely_buyer_left: zh ? '很可能买却离开了' : 'Likely buyer who left',
    borderline: zh ? '可能买' : 'Borderline',
    unlikely: zh ? '不太可能买' : 'Unlikely buyer',
    booked: zh ? '已出票的一单' : 'A completed booking',
  };
  const exampleLabel = (k: string) => EXAMPLE_LABELS[k] || k;

  const shown = whatIf || att;
  const reasonItems = (shown?.reasons || []).map((r: any) => ({
    key: r.factor,
    label: reasonText(r.factor, r.value, zh),
    value: r.effect,
  }));
  const setF = (k: string, v: any) => setForm((f: any) => ({ ...f, [k]: v }));
  const effects: any[] = overview.effects || [];

  return (
    <div className="space-y-6">
      <SpotlightCard className="p-6 space-y-2">
        <span className="text-xs font-medium" style={{ color: 'var(--muted)' }}>
          {zh ? '步骤 2 · 预测与解释' : 'Step 2 · Predict & explain'}
        </span>
        <h2 className="font-display text-xl font-extrabold">{zh ? '这个人会买吗？为什么？' : 'Will this traveler book — and why?'}</h2>
        <p className="text-sm leading-relaxed" style={{ color: 'var(--muted)' }}>
          {zh
            ? `随机森林模型给每一次预订尝试打分，再换算成"购买概率"：和它很像的尝试里最后出票的比例。普通尝试约 ${fmtPct(overview.typical_chance, 0)}。下面把概率拆成每个因素的贡献（类似 SHAP 的方法），还可以改条件看看概率怎么变。`
            : `The random forest scores every booking attempt; the score is turned into a booking chance — the share of similar attempts that ended in a booking (typical: ${fmtPct(overview.typical_chance, 0)}). Below, the chance is split into each factor's contribution (a SHAP-style method), and you can change the attempt to see how the chance moves.`}
        </p>
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {examples.map((e) => (
            <button
              key={e.kind}
              type="button"
              onClick={() => loadAttempt(e.idx)}
              className="rounded-lg border px-2.5 py-1 text-xs cursor-pointer hover:border-[var(--accent)]"
              style={{ borderColor: att?.idx === e.idx ? 'var(--accent)' : 'var(--line)' }}
            >
              {exampleLabel(e.kind)} · {fmtPct(e.chance, 0)}
            </button>
          ))}
          <span className="flex items-center gap-1.5 ml-auto">
            <input
              value={idxInput}
              onChange={(e) => setIdxInput(e.target.value.replace(/\D/g, ''))}
              onKeyDown={(e) => e.key === 'Enter' && idxInput && loadAttempt(Number(idxInput))}
              placeholder={zh ? '尝试编号' : 'Attempt #'}
              className="w-24 rounded-lg border px-2 py-1 text-xs font-num"
              style={fieldStyle}
            />
            <button type="button" onClick={() => idxInput && loadAttempt(Number(idxInput))} className="rounded-lg border p-1.5 cursor-pointer" style={{ borderColor: 'var(--line)' }} aria-label="Open attempt">
              <Search className="w-3.5 h-3.5" />
            </button>
          </span>
        </div>
      </SpotlightCard>

      {att && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Chance + reasons */}
          <SpotlightCard className="lg:col-span-7 p-6 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="text-xs" style={{ color: 'var(--muted)' }}>
                  {zh ? '预订尝试' : 'Attempt'} #{att.idx} · {att.attempt.route} · {att.attempt.market}
                  {whatIf && <span style={{ color: 'var(--accent)' }}> · {zh ? '模拟后' : 'what-if'}</span>}
                </div>
                <div className="flex items-baseline gap-3 mt-1">
                  <span className="font-display text-4xl font-extrabold font-num">{fmtPct(shown.chance, 0)}</span>
                  <span className="text-sm" style={{ color: 'var(--muted)' }}>
                    {zh ? '购买概率' : 'booking chance'} · {zh ? '普通尝试' : 'typical'} {fmtPct(shown.typical_chance, 0)}
                  </span>
                </div>
                {whatIf && (
                  <div className="text-xs mt-1 font-semibold" style={{ color: whatIf.chance >= att.chance ? 'var(--good)' : 'var(--bad)' }}>
                    {zh ? '原来' : 'was'} {fmtPct(att.chance, 0)} → {fmtPct(whatIf.chance, 0)} ({pts(whatIf.chance - att.chance)} {zh ? '个百分点' : 'pts'})
                  </div>
                )}
              </div>
              <div className="text-right text-xs space-y-1">
                <span
                  className="inline-block rounded-full px-2.5 py-0.5 font-semibold"
                  style={{ backgroundColor: att.booked ? 'var(--good-soft)' : 'var(--warn-soft)', color: att.booked ? 'var(--good)' : 'var(--warn)' }}
                >
                  {att.booked ? (zh ? '实际：出票了' : 'Outcome: booked') : zh ? '实际：没有出票' : 'Outcome: not booked'}
                </span>
                <div style={{ color: 'var(--muted)' }}>
                  {(() => {
                    const top = Math.max(1, Math.round((1 - shown.percentile) * 100));
                    return zh ? `购买可能性排在前 ${top}%` : `Top ${top}% most likely to book`;
                  })()}
                </div>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-xs font-semibold" style={{ color: 'var(--muted)' }}>
                {zh ? '每个因素让概率高了或低了多少（百分点，与普通尝试相比）' : 'How much each factor raises or lowers the chance (points, vs a typical attempt)'}
              </div>
              <DivergingBars items={reasonItems} format={(v) => pts(v)} />
            </div>

            {att.similar && !whatIf && (
              <p className="text-xs rounded-lg px-3 py-2" style={{ backgroundColor: 'var(--surface-2)' }}>
                {zh
                  ? `核对：概率相近（±3 个点）的 ${fmtInt(att.similar.attempts)} 次尝试里，实际有 ${fmtPct(att.similar.rate, 1)} 出票。`
                  : `Check: of ${fmtInt(att.similar.attempts)} attempts with a similar chance (±3 pts), ${fmtPct(att.similar.rate, 1)} actually booked.`}
                {att.in_sample && (zh ? '（在训练数据上核对，偏乐观）' : ' (checked on training data, so optimistic)')}
              </p>
            )}
          </SpotlightCard>

          {/* Best follow-up */}
          <SpotlightCard className="lg:col-span-5 p-6 space-y-3">
            <h3 className="font-display text-base font-bold">{zh ? '如果没买，怎么跟进最划算？' : 'If they did not book, which follow-up pays?'}</h3>
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left" style={{ color: 'var(--muted)' }}>
                  <th className="py-1">{zh ? '方式' : 'Follow-up'}</th>
                  <th className="py-1 text-right">{zh ? '预计挽回' : 'Expected bookings'}</th>
                  <th className="py-1 text-right">{zh ? '预期收益' : 'Expected gain'}</th>
                </tr>
              </thead>
              <tbody>
                {shown.actions.options.map((o: any) => (
                  <tr key={o.action} className="border-t" style={{ borderColor: 'var(--line)' }}>
                    <td className="py-1.5 font-semibold" style={{ color: ACTION_COLOR[o.action as keyof typeof ACTION_COLOR] }}>
                      {actionLabel(o.action, zh)} {o.best && <span className="ml-1 rounded px-1 text-[10px]" style={{ backgroundColor: 'var(--signal)', color: 'var(--signal-ink)' }}>{zh ? '最佳' : 'best'}</span>}
                    </td>
                    <td className="py-1.5 text-right font-num">{o.expected_bookings.toFixed(3)}</td>
                    <td className="py-1.5 text-right font-num" style={{ color: o.expected_gain > 0 ? 'var(--good)' : 'var(--bad)' }}>
                      ${o.expected_gain.toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="text-[11px]" style={{ color: 'var(--muted)' }}>
              {zh
                ? '预期收益 = 购买概率 × 挽回比例 × 每单毛利 − 联系成本 − 让利。都为负时不跟进。'
                : 'Expected gain = chance × win-back rate × margin per booking − contact cost − incentive. If all are negative, no follow-up.'}
            </p>
          </SpotlightCard>
        </div>
      )}

      {/* What-if */}
      {form && (
        <SpotlightCard className="p-6 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-base font-bold flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4" />
              {zh ? '模拟：如果条件变了呢？' : 'What if something were different?'}
            </h3>
            <div className="flex gap-2 text-xs">
              <button type="button" onClick={() => { setForm({ ...att.attempt }); setWhatIf(null); }} className="flex items-center gap-1.5 rounded-lg border px-3 py-1.5 font-semibold cursor-pointer" style={{ borderColor: 'var(--line)' }}>
                <RefreshCw className="w-3.5 h-3.5" />
                {zh ? '恢复原样' : 'Reset'}
              </button>
              <button type="button" onClick={runWhatIf} className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold cursor-pointer" style={{ backgroundColor: 'var(--signal)', color: 'var(--signal-ink)' }}>
                <Gauge className="w-3.5 h-3.5" />
                {zh ? '重新计算概率' : 'Recalculate chance'}
              </button>
            </div>
          </div>
          <p className="text-xs" style={{ color: 'var(--muted)' }}>
            {zh
              ? '例如：改成网页预订、提前更多天、加购行李，看看概率会怎么变。这能帮你想到该在结账页改什么（比如在手机端更早展示行李选项）。'
              : 'For example: switch to the web, book further ahead, add baggage — and see how the chance moves. It suggests what to change in checkout (for example, showing baggage earlier on mobile).'}
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3 text-xs">
            <label className="space-y-1">
              <span style={{ color: 'var(--muted)' }}>{factorLabel('channel', zh)}</span>
              <select value={form.channel} onChange={(e) => setF('channel', e.target.value)} className={field} style={fieldStyle}>
                <option value="Internet">{zh ? '网页' : 'Web'}</option>
                <option value="Mobile">{zh ? '手机' : 'Mobile'}</option>
              </select>
            </label>
            <label className="space-y-1">
              <span style={{ color: 'var(--muted)' }}>{factorLabel('trip', zh)}</span>
              <select value={form.trip} onChange={(e) => setF('trip', e.target.value)} className={field} style={fieldStyle}>
                {['RoundTrip', 'OneWay', 'CircleTrip'].map((v) => (
                  <option key={v} value={v}>
                    {bucketText('trip', v, zh)}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span style={{ color: 'var(--muted)' }}>{factorLabel('lead', zh)}</span>
              <input type="number" min={0} max={365} value={form.lead} onChange={(e) => setF('lead', Number(e.target.value))} className={field} style={fieldStyle} />
            </label>
            <label className="space-y-1">
              <span style={{ color: 'var(--muted)' }}>{factorLabel('stay', zh)}</span>
              <input type="number" min={0} max={400} value={form.stay} onChange={(e) => setF('stay', Number(e.target.value))} className={field} style={fieldStyle} />
            </label>
            <label className="space-y-1">
              <span style={{ color: 'var(--muted)' }}>{factorLabel('party', zh)}</span>
              <input type="number" min={1} max={9} value={form.pax} onChange={(e) => setF('pax', Number(e.target.value))} className={field} style={fieldStyle} />
            </label>
            <label className="space-y-1">
              <span style={{ color: 'var(--muted)' }}>{factorLabel('day', zh)}</span>
              <select value={form.day} onChange={(e) => setF('day', e.target.value)} className={field} style={fieldStyle}>
                {DAYS.map((d) => (
                  <option key={d} value={d}>
                    {bucketText('day', d, zh)}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span style={{ color: 'var(--muted)' }}>{factorLabel('hour', zh)}</span>
              <input type="number" min={0} max={23} value={form.hour} onChange={(e) => setF('hour', Number(e.target.value))} className={field} style={fieldStyle} />
            </label>
            <label className="space-y-1">
              <span style={{ color: 'var(--muted)' }}>{factorLabel('dur', zh)}</span>
              <input type="number" min={0.5} max={20} step={0.01} value={form.dur} onChange={(e) => setF('dur', Number(e.target.value))} className={field} style={fieldStyle} />
            </label>
            <label className="space-y-1">
              <span style={{ color: 'var(--muted)' }}>{factorLabel('route', zh)}</span>
              <input value={form.route} onChange={(e) => setF('route', e.target.value.toUpperCase())} className={field} style={fieldStyle} />
            </label>
            <label className="space-y-1 col-span-2">
              <span style={{ color: 'var(--muted)' }}>{factorLabel('market', zh)}</span>
              <input value={form.market} onChange={(e) => setF('market', e.target.value)} className={field} style={fieldStyle} />
            </label>
            {(['bag', 'seat', 'meal'] as const).map((k) => (
              <label key={k} className="flex items-center gap-2 pt-5 cursor-pointer">
                <input type="checkbox" checked={!!form[k]} onChange={(e) => setF(k, e.target.checked ? 1 : 0)} />
                {factorLabel(k, zh)}
              </label>
            ))}
          </div>
        </SpotlightCard>
      )}

      {/* What drives booking chance overall */}
      <SpotlightCard className="p-6 space-y-4">
        <h3 className="font-display text-base font-bold">{zh ? '整体来看：哪些因素影响购买概率？' : 'Across all attempts: what moves the booking chance?'}</h3>
        <p className="text-xs" style={{ color: 'var(--muted)' }}>
          {zh
            ? '每个因素按影响大小排序；条形是该取值的平均贡献（百分点）。航线和国家只显示最常见的 10 个。这是模型学到的规律，不等于因果，需要实验验证。'
            : 'Factors sorted by influence; each bar is the average contribution of that value (points). Routes and markets show the 10 most common. These are patterns the model learned, not proven causes — experiments test them.'}
        </p>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {effects.slice(0, 9).map((f) => (
            <div key={f.factor} className="space-y-2">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-sm font-semibold">{factorLabel(f.factor, zh)}</span>
                <span className="text-[11px] font-num" style={{ color: 'var(--muted)' }}>
                  {zh ? '平均影响' : 'avg impact'} ±{(f.importance * 100).toFixed(1)}
                </span>
              </div>
              <DivergingBars
                items={f.buckets.map((b: any) => ({ key: b.value, label: bucketText(f.factor, b.value, zh), sub: fmtInt(b.attempts), value: b.effect }))}
                format={(v) => pts(v)}
              />
            </div>
          ))}
        </div>
      </SpotlightCard>
    </div>
  );
};
