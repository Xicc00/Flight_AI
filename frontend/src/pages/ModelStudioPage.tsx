import React, { useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { CheckCircle2, Cpu, Download, Play, Upload } from 'lucide-react';
import { apiFetch } from '../api/client';
import { ModelTrust } from '../components/ModelTrust';
import { PageHeader } from '../components/PageHeader';
import { RadialGauge, SpotlightCard } from '../components/MotionPrimitives';
import { useApp } from '../context/AppContext';
import { fmtInt, fmtPct } from '../utils/format';

export const ModelStudioPage: React.FC = () => {
  const { dataVersion, bumpDataVersion, refreshWorkspaceAndDatasets, showToast, lang } = useApp();
  const [data, setData] = useState<any>(null);
  const [nEstimators, setNEstimators] = useState<number>(40);
  const [maxDepth, setMaxDepth] = useState<number>(8);
  const [minLeaf] = useState<number>(25);
  const [modelName, setModelName] = useState<string>('');
  const [training, setTraining] = useState<boolean>(false);
  const [hoveredDecile, setHoveredDecile] = useState<number | null>(null);
  const [hoveredDriver, setHoveredDriver] = useState<string | null>(null);

  const zh = lang === 'zh';

  const loadModels = useCallback(async () => {
    try {
      const res = await apiFetch('/api/models');
      setData(res);
    } catch (e: any) {
      showToast(e.message || 'Failed to load model studio');
    }
  }, [showToast]);

  useEffect(() => {
    loadModels();
  }, [dataVersion, loadModels]);

  const handleTrain = async (e: React.FormEvent) => {
    e.preventDefault();
    setTraining(true);
    try {
      const res = await apiFetch('/api/models/train', {
        method: 'POST',
        body: JSON.stringify({
          name: modelName.trim() || undefined,
          n_estimators: nEstimators,
          max_depth: maxDepth,
          min_samples_leaf: minLeaf,
        }),
      });
      await refreshWorkspaceAndDatasets();
      await loadModels();
      showToast(
        zh
          ? `在线训练完成！新模型 ROC-AUC = ${res.model.roc_auc.toFixed(4)}，前 20% 转化率 = ${fmtPct(res.model.top20_booking_rate)}`
          : `Model trained! Hold-out ROC-AUC = ${res.model.roc_auc.toFixed(4)}, Top-20% = ${fmtPct(res.model.top20_booking_rate)}`
      );
      setModelName('');
    } catch (ex: any) {
      showToast(ex.message || 'Training failed');
    } finally {
      setTraining(false);
    }
  };

  const handleUploadForest = async (file: File | null) => {
    if (!file) return;
    const fd = new FormData();
    fd.append('file', file);
    try {
      await apiFetch('/api/models/upload', { method: 'POST', body: fd });
      await refreshWorkspaceAndDatasets();
      await loadModels();
      showToast(zh ? '外部 forest.json 模型已上传并激活' : 'Uploaded forest.json model and activated');
    } catch (ex: any) {
      showToast(ex.message || 'Model upload failed');
    }
  };

  const handleActivate = async (id: number) => {
    await apiFetch(`/api/models/${id}/activate`, { method: 'POST' });
    bumpDataVersion();
    await loadModels();
    showToast(zh ? '已切换活跃评分模型' : 'Switched active scoring model');
  };

  const active = data?.active_model;
  const thesis = data?.thesis_baseline;
  const deciles: number[] = active?.decile_rates || [];
  const maxDec = deciles.length ? Math.max(...deciles) * 1.15 : 0.5;
  const drivers: any[] = data?.global_drivers || [];
  const maxDrv = drivers.length ? drivers[0].mean_abs_effect || 0.01 : 0.01;

  return (
    <div className="page-in space-y-6">
      <PageHeader
        eyebrow={zh ? '步骤 4 · 预测模型' : 'Step 4 · Prediction model'}
        title={zh ? '模型工作台' : 'Model studio'}
        subtitle={
          zh
            ? '随机森林预测每次预订尝试会不会出票。这里看它在留出数据上的表现、重新训练、上传或切换模型，并检查概率是否可信。'
            : 'The random forest predicts whether each booking attempt ends in a booking. See how it does on held-out data, retrain, upload or switch models, and check that its chances can be trusted.'
        }
      />
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Benchmark + Animated Decile Lift Chart */}
        <SpotlightCard className="lg:col-span-7 p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <span className="text-xs font-medium text-[var(--muted)]">
                {zh ? '留出集检验' : 'Hold-out test'}
              </span>
              <h2 className="font-display text-xl font-extrabold mt-0.5">
                {zh ? '模型预测性能对比 (20% 留出集验证)' : 'Model Hold-Out Benchmark'}
              </h2>
            </div>

            {active && (
              <div className="flex items-center gap-4">
                <RadialGauge
                  value={active.roc_auc}
                  max={1}
                  label="ROC-AUC"
                  sub={zh ? '排序准确度（0.5 = 随机猜）' : 'Ranking quality (0.5 = chance)'}
                  displayText={active.roc_auc.toFixed(3)}
                  gradientId="aucGauge"
                />
                <RadialGauge
                  value={active.top20_booking_rate}
                  max={0.5}
                  label={zh ? '分数前 20% 的出票率' : 'Top-20% booking rate'}
                  sub={zh ? `整体为 ${fmtPct(active.test_base_rate)}` : `vs ${fmtPct(active.test_base_rate)} overall`}
                  displayText={fmtPct(active.top20_booking_rate, 0)}
                  gradientId="top20Gauge"
                />
              </div>
            )}
          </div>

          {thesis && (
            <div className="overflow-x-auto rounded-xl border" style={{ borderColor: 'var(--line)' }}>
              <table className="w-full text-xs sm:text-sm">
                <thead>
                  <tr className="border-b text-xs" style={{ borderColor: 'var(--line)', color: 'var(--muted)', backgroundColor: 'var(--surface-2)' }}>
                    <th className="py-2.5 text-left">{zh ? '模型架构' : 'Model Architecture'}</th>
                    <th className="py-2.5 text-right whitespace-nowrap">ROC-AUC</th>
                    <th className="py-2.5 text-right whitespace-nowrap">{zh ? '前 20% 转化率' : 'Top-Fifth Rate'}</th>
                    <th className="py-2.5 text-right whitespace-nowrap">{zh ? '平均基准' : 'Average'}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="border-b" style={{ borderColor: 'var(--line)' }}>
                    <td className="py-3">{thesis.name}</td>
                    <td className="py-3 text-right font-num">{thesis.auc.toFixed(4)}</td>
                    <td className="py-3 text-right font-num">{fmtPct(thesis.top20_booking_rate, 2)}</td>
                    <td className="py-3 text-right font-num">{fmtPct(thesis.test_base_rate, 2)}</td>
                  </tr>
                  {active && (
                    <tr
                      style={{
                        background: 'var(--signal-soft)',
                      }}
                    >
                      <td className="py-3 font-bold">
                        {active.name}{' '}
                        <span className="font-num text-xs text-[var(--ink)]">({active.version_tag})</span>
                      </td>
                      <td className="py-3 text-right font-num font-extrabold text-[var(--ink)]">{active.roc_auc.toFixed(4)}</td>
                      <td className="py-3 text-right font-num font-extrabold text-[var(--good)]">{fmtPct(active.top20_booking_rate, 2)}</td>
                      <td className="py-3 text-right font-num">{fmtPct(active.test_base_rate, 2)}</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}

          {/* Animated Decile Column Chart with Interactive Hover Tooltip */}
          {deciles.length > 0 && (
            <div className="pt-2">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                <h3 className="text-sm font-semibold" style={{ color: 'var(--ink)' }}>
                  {zh ? '留出测试集：按模型分数分成十组，每组的实际出票率' : 'Held-out test: booking rate in each tenth of model scores'}
                </h3>
                {hoveredDecile !== null && deciles[hoveredDecile] != null && (
                  <motion.div
                    initial={{ opacity: 0, scale: 0.92 }}
                    animate={{ opacity: 1, scale: 1 }}
                    className="rounded-full border px-3 py-0.5 text-[11px] font-num font-bold text-[var(--ink)]"
                    style={{ borderColor: 'var(--line-strong)', backgroundColor: 'var(--accent-soft)' }}
                  >
                    Decile D{hoveredDecile + 1}: {fmtPct(deciles[hoveredDecile], 1)} (
                    {(deciles[hoveredDecile] / Math.max(0.001, active?.test_base_rate || 0.15)).toFixed(2)}× vs avg)
                  </motion.div>
                )}
              </div>
              <div
                className="relative h-48 pt-6 border-b flex items-end gap-2.5 px-2"
                style={{ borderColor: 'var(--line)' }}
                onMouseLeave={() => setHoveredDecile(null)}
              >
                {deciles.map((v, i) => {
                  const hPct = Math.max(3, (100 * v) / maxDec);
                  const isHov = hoveredDecile === i;
                  const isDim = hoveredDecile !== null && hoveredDecile !== i;
                  // the top fifth (D1-D2) is the group the model would act on first
                  const barGrad = i < 2 ? 'var(--signal)' : 'var(--line-strong)';
                  return (
                    <div
                      key={i}
                      onMouseEnter={() => setHoveredDecile(i)}
                      className="flex-1 h-full flex items-end cursor-pointer"
                    >
                      <motion.div
                        className="relative w-full rounded-t-lg transition-opacity duration-200"
                        style={{
                          background: barGrad,
                          opacity: isDim ? 0.45 : 1,
                          boxShadow: 'none',
                        }}
                        initial={{ height: 0 }}
                        animate={{
                          height: `${hPct.toFixed(1)}%`,
                          scaleX: isHov ? 1.08 : 1,
                        }}
                        transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
                      >
                        <span
                          className={`absolute -top-5 inset-x-0 text-center text-[11px] font-num font-bold transition-transform ${
                            isHov ? 'scale-125 text-[var(--ink)]' : ''
                          }`}
                        >
                          {fmtPct(v, 0)}
                        </span>
                      </motion.div>
                    </div>
                  );
                })}
                <div
                  className="absolute inset-x-0 border-t-2 border-dashed pointer-events-none"
                  style={{
                    bottom: `${((100 * (active?.test_base_rate || 0.15)) / maxDec).toFixed(1)}%`,
                    borderColor: 'var(--ink)',
                    opacity: 0.55,
                  }}
                />
              </div>
              <div className="flex gap-2.5 px-2 pt-1.5 text-[11px] font-num font-semibold" style={{ color: 'var(--muted)' }}>
                {deciles.map((_, i) => (
                  <span key={i} className="flex-1 text-center">
                    D{i + 1}
                  </span>
                ))}
              </div>
              <p className="text-xs mt-2.5" style={{ color: 'var(--muted)' }}>
                {zh
                  ? `黄色是分数最高的两组（前 20%）；虚线是平均出票率 (${fmtPct(active?.test_base_rate)})；基于 ${fmtInt(active?.test_rows)} 条留出数据。`
                  : `Yellow: the top fifth of scores. Dashed line: average booking rate (${fmtPct(active?.test_base_rate)}). Measured on ${fmtInt(active?.test_rows)} held-out attempts.`}
              </p>
            </div>
          )}
        </SpotlightCard>

        {/* Right: Global TreeSHAP Drivers */}
        <SpotlightCard delay={0.1} className="lg:col-span-5 p-6 space-y-4">
          <div>
            <span className="text-xs font-medium text-[var(--muted)]">
              {zh ? '模型主要看什么' : 'What the model looks at'}
            </span>
            <h2 className="font-display text-xl font-extrabold mt-0.5">
              {zh ? '影响模型评分的全局特征权重' : 'What Drives the Scores Globally'}
            </h2>
            <p className="text-xs mt-1" style={{ color: 'var(--muted)' }}>
              {zh
                ? `已对 ${fmtInt(data?.scored_rows)} 条预订尝试执行向量化路径归因。`
                : `Mean absolute tree-path contribution across ${fmtInt(data?.scored_rows)} scored attempts.`}
            </p>
          </div>

          <div className="space-y-1.5 pt-1" onMouseLeave={() => setHoveredDriver(null)}>
            {drivers.map((d, idx) => {
              const isHov = hoveredDriver === d.feature;
              return (
                <motion.div
                  key={d.feature}
                  onMouseEnter={() => setHoveredDriver(d.feature)}
                  animate={{ x: isHov ? 5 : 0 }}
                  transition={{ duration: 0.18 }}
                  className="grid grid-cols-12 items-center gap-2 text-xs rounded-lg px-2 py-1 -mx-2 hover:bg-[var(--accent)]/10 cursor-default"
                >
                  <span className={`col-span-5 truncate font-medium ${isHov ? 'text-[var(--ink)] font-bold' : ''}`} title={d.label}>
                    {d.label}
                  </span>
                  <div className="col-span-5 h-2.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--paper)' }}>
                    <motion.div
                      className="h-full rounded-full"
                      style={{
                        background: 'var(--accent)',
                        boxShadow: 'none',
                      }}
                      initial={{ width: 0 }}
                      animate={{ width: `${Math.min(100, (100 * d.mean_abs_effect) / maxDrv).toFixed(1)}%` }}
                      transition={{ duration: 0.65, delay: idx * 0.03 }}
                    />
                  </div>
                  <span className={`col-span-2 text-right font-num font-semibold ${isHov ? 'text-[var(--ink)]' : ''}`}>
                    {d.mean_abs_effect.toFixed(3)}
                  </span>
                </motion.div>
              );
            })}
          </div>
        </SpotlightCard>
      </div>

      {/* Online Retraining Studio */}
      <SpotlightCard delay={0.16} className="p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl flex items-center justify-center text-[var(--ink)] border border-[var(--line)] bg-[var(--surface-2)]">
              <Cpu className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-display text-lg font-extrabold">
                {zh ? '用这份数据重新训练模型' : 'Retrain the model on this export'}
              </h3>
              <p className="text-xs" style={{ color: 'var(--muted)' }}>
                {zh
                  ? '基于当前活跃数据快照一键在线重训随机森林，自动输出留出集 AUC 并注册新版本。'
                  : 'Train a bespoke Random Forest directly on the active dataset snapshot and version it.'}
              </p>
            </div>
          </div>

          <label className="glass-card inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold cursor-pointer hover:border-[var(--accent)]">
            <Upload className="w-3.5 h-3.5 text-[var(--accent)]" />
            {zh ? '导入外部 forest.json' : 'Upload forest.json'}
            <input
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(e) => handleUploadForest(e.target.files?.[0] || null)}
            />
          </label>
        </div>

        <form onSubmit={handleTrain} className="grid grid-cols-1 sm:grid-cols-5 gap-3 items-end">
          <label className="text-xs flex flex-col gap-1.5 sm:col-span-2">
            <span className="font-semibold" style={{ color: 'var(--muted)' }}>{zh ? '模型版本名称（可选）' : 'Custom Model Name (optional)'}</span>
            <input
              type="text"
              placeholder={zh ? '如：Q4 亚太航线重训版' : 'e.g. Q4 APAC Route Retrain'}
              value={modelName}
              onChange={(e) => setModelName(e.target.value)}
              className="rounded-xl border px-3.5 py-2 text-xs"
              style={{ borderColor: 'var(--line)', backgroundColor: 'var(--surface-solid)' }}
            />
          </label>

          <label className="text-xs flex flex-col gap-1.5">
            <span className="font-semibold" style={{ color: 'var(--muted)' }}>Trees (n_estimators)</span>
            <input
              type="number"
              min={10}
              max={150}
              value={nEstimators}
              onChange={(e) => setNEstimators(Number(e.target.value) || 40)}
              className="rounded-xl border px-3.5 py-2 text-xs font-num"
              style={{ borderColor: 'var(--line)', backgroundColor: 'var(--surface-solid)' }}
            />
          </label>

          <label className="text-xs flex flex-col gap-1.5">
            <span className="font-semibold" style={{ color: 'var(--muted)' }}>Max Depth</span>
            <input
              type="number"
              min={3}
              max={14}
              value={maxDepth}
              onChange={(e) => setMaxDepth(Number(e.target.value) || 8)}
              className="rounded-xl border px-3.5 py-2 text-xs font-num"
              style={{ borderColor: 'var(--line)', backgroundColor: 'var(--surface-solid)' }}
            />
          </label>

          <button
            type="submit"
            disabled={training}
            className="btn-aurora inline-flex items-center justify-center gap-1.5 rounded-xl py-2.5 px-4 text-xs font-bold cursor-pointer disabled:opacity-50"
          >
            <Play className="w-3.5 h-3.5" />
            {training ? (zh ? '正在拟合随机森林…' : 'Training RF…') : zh ? '立即在线重训' : 'Train Model Now'}
          </button>
        </form>

        <div className="overflow-x-auto pt-1">
          <table className="w-full text-xs sm:text-sm">
            <thead>
              <tr className="border-b text-xs" style={{ borderColor: 'var(--line)', color: 'var(--muted)' }}>
                <th className="py-2.5 text-left">{zh ? '版本' : 'Version'}</th>
                <th className="py-2.5 text-left">{zh ? '模型名称' : 'Model Name'}</th>
                <th className="py-2.5 text-right">ROC-AUC</th>
                <th className="py-2.5 text-right">{zh ? '前 20% 转化率' : 'Top-20% Rate'}</th>
                <th className="py-2.5 text-right">{zh ? '树数量 / 深度' : 'Trees / Depth'}</th>
                <th className="py-2.5 text-right">{zh ? '操作' : 'Actions'}</th>
              </tr>
            </thead>
            <tbody>
              {(data?.models || []).map((m: any) => (
                <tr key={m.id} className="border-b last:border-0 hover:bg-[var(--accent)]/5 transition" style={{ borderColor: 'var(--line)' }}>
                  <td className="py-3 font-num text-xs text-[var(--ink)]">{m.version_tag}</td>
                  <td className="py-3 font-semibold">{m.name}</td>
                  <td className="py-3 text-right font-num font-bold">{m.roc_auc.toFixed(4)}</td>
                  <td className="py-3 text-right font-num text-[var(--good)]">{fmtPct(m.top20_booking_rate, 2)}</td>
                  <td className="py-3 text-right font-num">
                    {m.n_estimators} / d={m.max_depth}
                  </td>
                  <td className="py-3 text-right space-x-2 whitespace-nowrap">
                    <a
                      href={`/api/models/${m.id}/download`}
                      className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold hover:border-[var(--accent)]"
                      style={{ borderColor: 'var(--line)' }}
                    >
                      <Download className="w-3 h-3" /> JSON
                    </a>
                    {m.is_active ? (
                      <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold" style={{ backgroundColor: 'var(--good-soft)', color: 'var(--good)' }}>
                        <CheckCircle2 className="w-3 h-3" /> {zh ? '活跃' : 'Active'}
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleActivate(m.id)}
                        className="rounded-lg border px-2.5 py-1 text-[11px] font-bold cursor-pointer hover:border-[var(--accent)]"
                        style={{ borderColor: 'var(--line)' }}
                      >
                        {zh ? '激活' : 'Activate'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </SpotlightCard>

      <ModelTrust />
    </div>
  );
};
