import React, { useEffect, useState } from 'react';
import { apiFetch } from '../api/client';
import { useApp } from '../context/AppContext';
import { fmtInt, fmtPct } from '../utils/format';
import { Histogram, LineChart } from './Charts';
import { SpotlightCard } from './MotionPrimitives';

/** Can the booking chances be trusted? Calibration, ranking power and the spread of chances. */
export const ModelTrust: React.FC = () => {
  const { lang, dataVersion, workspace } = useApp();
  const zh = lang === 'zh';
  const [ov, setOv] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    apiFetch('/api/predict/overview')
      .then((r) => {
        setOv(r);
        setErr(null);
      })
      .catch((e) => setErr(e.message));
  }, [dataVersion, workspace?.active_model_id, workspace?.active_dataset_id]);

  if (err) {
    return (
      <SpotlightCard className="p-6 text-sm" style={{ color: 'var(--muted)' }}>
        {err}
      </SpotlightCard>
    );
  }
  if (!ov) return null;
  const cal = ov.calibration;
  const calPts = cal.bins.map((b: any) => ({ x: b.predicted, y: b.observed }));
  const maxCal = Math.max(0.05, ...cal.bins.map((b: any) => Math.max(b.predicted, b.observed))) * 1.05;
  const gains = ov.gains.map((g: any) => ({ x: g.share_attempts, y: g.share_bookings }));
  const at20 = ov.gains.find((g: any) => Math.abs(g.share_attempts - 0.2) < 0.001);

  return (
    <SpotlightCard className="p-6 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-display text-base font-bold">{zh ? '购买概率可信吗？' : 'Can the booking chances be trusted?'}</h3>
          <p className="text-xs mt-1" style={{ color: 'var(--muted)' }}>
            {zh
              ? `在当前数据「${ov.dataset.name}」上检查（${fmtInt(ov.dataset.rows)} 次尝试）。`
              : `Checked on the current export “${ov.dataset.name}” (${fmtInt(ov.dataset.rows)} attempts).`}
            {ov.in_sample && (zh ? ' 这是模型的训练数据，结果偏乐观；上传新数据可以做真正的检验。' : ' This is the model’s training data, so results are optimistic; upload newer data for a real test.')}
          </p>
        </div>
        <div className="flex gap-3 text-xs font-num">
          <span className="rounded-lg border px-2 py-1" style={{ borderColor: 'var(--line)' }}>
            AUC {ov.current_quality.auc?.toFixed(3) ?? '—'}
          </span>
          <span className="rounded-lg border px-2 py-1" style={{ borderColor: 'var(--line)' }}>
            Brier {cal.brier}
          </span>
          <span className="rounded-lg border px-2 py-1" style={{ borderColor: 'var(--line)' }}>
            {zh ? '校准误差' : 'Calibration error'} {fmtPct(cal.ece, 1)}
          </span>
        </div>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="space-y-1">
          <div className="text-sm font-semibold">{zh ? '说 30% 的，真的有 30% 买了吗？' : 'When it says 30%, do 30% book?'}</div>
          <LineChart
            ariaLabel={zh ? '校准曲线' : 'Calibration curve'}
            series={[
              { points: [{ x: 0, y: 0 }, { x: maxCal, y: maxCal }], color: 'var(--muted)', label: zh ? '完全准确' : 'Perfect', dashed: true },
              { points: calPts, color: 'var(--info)', label: zh ? '实际出票率' : 'Observed rate' },
            ]}
            xMax={maxCal}
            yMax={maxCal}
            xFormat={(v) => fmtPct(v, 0)}
            yFormat={(v) => fmtPct(v, 0)}
            height={230}
            width={360}
          />
        </div>
        <div className="space-y-1">
          <div className="text-sm font-semibold">{zh ? '按概率排序能找到多少订单？' : 'How many bookings does the ranking find?'}</div>
          <LineChart
            ariaLabel={zh ? '累计增益曲线' : 'Cumulative gains'}
            series={[
              { points: [{ x: 0, y: 0 }, { x: 1, y: 1 }], color: 'var(--muted)', label: zh ? '随机' : 'Random', dashed: true },
              { points: gains, color: 'var(--good)', label: zh ? '按模型排序' : 'Model ranking' },
            ]}
            xMax={1}
            yMax={1}
            xFormat={(v) => fmtPct(v, 0)}
            yFormat={(v) => fmtPct(v, 0)}
            height={230}
            width={360}
          />
          {at20 && (
            <p className="text-[11px]" style={{ color: 'var(--muted)' }}>
              {zh ? `概率最高的 20% 尝试里包含了 ${fmtPct(at20.share_bookings, 0)} 的订单。` : `The top 20% by chance contain ${fmtPct(at20.share_bookings, 0)} of all bookings.`}
            </p>
          )}
        </div>
        <div className="space-y-1">
          <div className="text-sm font-semibold">{zh ? '没完成的预订，概率分布' : 'Chances of unfinished attempts'}</div>
          <Histogram counts={ov.abandoned.histogram} ariaLabel={zh ? '概率分布' : 'Distribution of booking chances'} />
          <p className="text-[11px]" style={{ color: 'var(--muted)' }}>
            {zh
              ? `${fmtInt(ov.abandoned.attempts)} 次没完成，平均概率 ${fmtPct(ov.abandoned.mean_chance, 1)}。右边那一小部分就是值得追回的人。`
              : `${fmtInt(ov.abandoned.attempts)} unfinished, average chance ${fmtPct(ov.abandoned.mean_chance, 1)}. The small group on the right is worth winning back.`}
          </p>
        </div>
      </div>
    </SpotlightCard>
  );
};
