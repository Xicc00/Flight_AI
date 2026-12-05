import React, { useState } from 'react';
import { CheckCircle2, Database, FileSpreadsheet, Sparkles, Upload, X, AlertTriangle } from 'lucide-react';
import { apiFetch } from '../api/client';
import { useApp } from '../context/AppContext';
import { fmtInt } from '../utils/format';

const REQUIRED_FIELDS = [
  { key: 'num_passengers', label: 'Party Size (num_passengers)' },
  { key: 'sales_channel', label: 'Sales Channel (Internet / Mobile)' },
  { key: 'trip_type', label: 'Trip Type (RoundTrip / OneWay / CircleTrip)' },
  { key: 'purchase_lead', label: 'Purchase Lead Days (purchase_lead)' },
  { key: 'length_of_stay', label: 'Length of Stay Days (length_of_stay)' },
  { key: 'flight_hour', label: 'Departure Hour 0–23 (flight_hour)' },
  { key: 'flight_day', label: 'Departure Day Mon–Sun (flight_day)' },
  { key: 'route', label: 'Route Code e.g. AKLKUL (route)' },
  { key: 'booking_origin', label: 'Booking Country / Market (booking_origin)' },
  { key: 'wants_extra_baggage', label: 'Extra Baggage 0/1 (wants_extra_baggage)' },
  { key: 'wants_preferred_seat', label: 'Preferred Seat 0/1 (wants_preferred_seat)' },
  { key: 'wants_in_flight_meals', label: 'In-Flight Meals 0/1 (wants_in_flight_meals)' },
  { key: 'flight_duration', label: 'Flight Duration Hours (flight_duration)' },
  { key: 'booking_complete', label: 'Outcome: Completed 0/1 (booking_complete)' },
];

const OPTIONAL_TELEMETRY_FIELDS = [
  { key: 'attempt_timestamp', label: 'Attempt Timestamp (auto-computes real weekly span)' },
  { key: 'visitor_id', label: 'Visitor / User ID (enables Cross-Device Attribution)' },
  { key: 'booking_value', label: 'Booking Order Value (enables exact Revenue at Stake)' },
];

interface PreviewResponse {
  headers: string[];
  total_rows: number;
  preview_rows: Array<Record<string, string>>;
  suggested_mapping: Record<string, string | null>;
  missing_required: string[];
}

export const CsvUploadModal: React.FC = () => {
  const { uploadModalOpen, setUploadModalOpen, refreshWorkspaceAndDatasets, showToast, lang, workspace } = useApp();
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<PreviewResponse | null>(null);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [periodLabel, setPeriodLabel] = useState<string>('Weekly Checkout Export');
  const [weeksCovered, setWeeksCovered] = useState<number>(workspace?.default_weeks || 4);
  const [minN, setMinN] = useState<number>(workspace?.min_group_size || 300);
  const [normalizeValues, setNormalizeValues] = useState<boolean>(true);
  const [busy, setBusy] = useState<boolean>(false);
  const [err, setErr] = useState<string | null>(null);

  if (!uploadModalOpen) return null;

  const zh = lang === 'zh';

  const handleFilePick = async (picked: File | null) => {
    if (!picked) return;
    setFile(picked);
    setPeriodLabel(picked.name.replace(/\.csv$/i, ''));
    setErr(null);
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('file', picked);
      const res = await apiFetch<PreviewResponse>('/api/datasets/preview', {
        method: 'POST',
        body: fd,
      });
      setPreview(res);
      const nextMap: Record<string, string> = {};
      Object.entries(res.suggested_mapping).forEach(([k, v]) => {
        if (v) nextMap[k] = v;
      });
      setMapping(nextMap);
    } catch (e: any) {
      setErr(e.message || 'Failed to inspect CSV');
    } finally {
      setBusy(false);
    }
  };

  const handleUploadConfirm = async () => {
    if (!file) return;
    setBusy(true);
    setErr(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('period_label', periodLabel);
      fd.append('weeks_covered', String(weeksCovered));
      fd.append('min_n', String(minN));
      fd.append('column_mapping_json', JSON.stringify(mapping));
      fd.append('normalize_values', String(normalizeValues));
      await apiFetch('/api/datasets/upload', { method: 'POST', body: fd });
      await refreshWorkspaceAndDatasets();
      showToast(zh ? '数据集已上传并完成自动化诊断' : 'Export uploaded and analysed');
      resetAndClose();
    } catch (e: any) {
      setErr(e.message || 'Upload failed');
    } finally {
      setBusy(false);
    }
  };

  const handleLoadPreset = async (preset: 'ba_50k' | 'ota_enriched') => {
    setBusy(true);
    setErr(null);
    try {
      await apiFetch(`/api/datasets/load-sample?preset=${preset}`, { method: 'POST' });
      await refreshWorkspaceAndDatasets();
      showToast(
        preset === 'ota_enriched'
          ? zh
            ? '已加载带跨设备 ID 与真实订单金额的增强 OTA 样本'
            : 'Loaded Enriched Multi-Device OTA Telemetry dataset'
          : zh
          ? '已加载英国航空 50,000 条基准样本'
          : 'Loaded British Airways 50,000-attempt benchmark dataset'
      );
      resetAndClose();
    } catch (e: any) {
      setErr(e.message || 'Preset failed');
    } finally {
      setBusy(false);
    }
  };

  const resetAndClose = () => {
    setFile(null);
    setPreview(null);
    setErr(null);
    setUploadModalOpen(false);
  };

  const unmappedCount = REQUIRED_FIELDS.filter((f) => !mapping[f.key]).length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-md">
      <div
        className="w-full max-w-4xl max-h-[90vh] overflow-y-auto rounded-2xl border shadow-2xl p-6"
        style={{ backgroundColor: 'var(--surface-solid)', borderColor: 'var(--line-strong)' }}
      >
        <div className="flex items-start justify-between gap-4 border-b pb-4" style={{ borderColor: 'var(--line)' }}>
          <div>
            <span className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--accent)' }}>
              {zh ? '智能数据接入与字段映射中心' : 'Data Ingestion & Smart Schema Adapter'}
            </span>
            <h2 className="font-display text-xl font-semibold mt-0.5">
              {zh ? '上传机票结账数据导出 (.CSV) 或选择内置数据集' : 'Upload Booking Funnel Export (.CSV) or Load Sample Preset'}
            </h2>
          </div>
          <button
            onClick={resetAndClose}
            className="rounded-lg p-1.5 hover:opacity-80 cursor-pointer"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Built-in Sample Presets */}
        <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-3">
          <button
            type="button"
            disabled={busy}
            onClick={() => handleLoadPreset('ba_50k')}
            className="flex items-start gap-3 rounded-xl border p-3.5 text-left transition hover:border-[var(--accent)] cursor-pointer"
            style={{ borderColor: 'var(--line)', backgroundColor: 'var(--surface-2)' }}
          >
            <Database className="w-5 h-5 shrink-0 mt-0.5" style={{ color: 'var(--accent)' }} />
            <div>
              <div className="font-semibold text-sm">
                {zh ? '基准数据集：British Airways 50,000 条预订数据' : 'Benchmark: British Airways 50,000 Attempts'}
              </div>
              <div className="text-xs mt-0.5" style={{ color: 'var(--muted)' }}>
                {zh
                  ? '论文与验收测试标准数据集（49,162 有效行，移动端 10.8% vs 网页端 15.5%）'
                  : 'Official thesis & acceptance spec dataset (49,162 usable attempts, 15.0% base conversion).'}
              </div>
            </div>
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => handleLoadPreset('ota_enriched')}
            className="flex items-start gap-3 rounded-xl border p-3.5 text-left transition hover:border-[var(--accent)] cursor-pointer"
            style={{ borderColor: 'var(--line)', backgroundColor: 'var(--surface-2)' }}
          >
            <Sparkles className="w-5 h-5 shrink-0 mt-0.5" style={{ color: 'var(--info)' }} />
            <div>
              <div className="font-semibold text-sm">
                {zh ? '商业增强数据集：含时间戳 + 跨设备 ID + 订单金额 (6,000 行)' : 'Commercial OTA Telemetry: Timestamp + Visitor ID + Order Value'}
              </div>
              <div className="text-xs mt-0.5" style={{ color: 'var(--muted)' }}>
                {zh
                  ? '演示自动字段别名识别、真实跨设备“手机浏览/电脑下单”归因校验与精确交易额测算'
                  : 'Demonstrates auto schema alias mapping, cross-device journey attribution & exact GBV calculation.'}
              </div>
            </div>
          </button>
        </div>

        {/* File Dropzone */}
        <div className="mt-4">
          <label
            className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed p-6 text-center cursor-pointer transition hover:border-[var(--accent)]"
            style={{ borderColor: 'var(--line)', backgroundColor: 'var(--paper)' }}
          >
            <Upload className="w-7 h-7 mb-2" style={{ color: 'var(--accent)' }} />
            <span className="font-medium text-sm">
              {file
                ? `${file.name} (${(file.size / 1024).toFixed(0)} KB)`
                : zh
                ? '点击选择任意 OTA 预订导出 CSV 文件（支持 UTF-8 / Windows-1252 编码）'
                : 'Click to select any OTA booking CSV export (UTF-8 / Windows-1252 supported)'}
            </span>
            <span className="text-xs mt-1" style={{ color: 'var(--muted)' }}>
              {zh
                ? '系统将自动匹配异构列名（如 GA4 / BigQuery / Amadeus 导出表），也可手动下拉映射'
                : 'Auto-maps heterogeneous column names (e.g., GA4, BigQuery, Amadeus exports) with manual override.'}
            </span>
            <input
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={(e) => handleFilePick(e.target.files?.[0] || null)}
            />
          </label>
        </div>

        {err && (
          <div
            className="mt-4 rounded-lg p-3 text-sm flex items-center gap-2"
            style={{ backgroundColor: 'var(--bad-soft)', color: 'var(--bad)' }}
          >
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{err}</span>
          </div>
        )}

        {preview && (
          <div className="mt-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3.5" style={{ borderColor: 'var(--line)' }}>
              <div className="flex items-center gap-2 text-sm">
                <FileSpreadsheet className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                <span>
                  {zh ? '检测到总行数：' : 'Detected rows:'}{' '}
                  <strong className="font-num">{fmtInt(preview.total_rows)}</strong> ·{' '}
                  {zh ? '原始列数：' : 'Columns:'}{' '}
                  <strong className="font-num">{preview.headers.length}</strong>
                </span>
              </div>
              <div>
                {unmappedCount === 0 ? (
                  <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold" style={{ backgroundColor: 'var(--good-soft)', color: 'var(--good)' }}>
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {zh ? '14 个核心字段已全部匹配' : 'All 14 required columns mapped'}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold" style={{ backgroundColor: 'var(--warn-soft)', color: 'var(--warn)' }}>
                    <AlertTriangle className="w-3.5 h-3.5" />
                    {unmappedCount} {zh ? '个字段未映射（若直接上传将触发 C1 阻断告警）' : 'unmapped column(s) — will trigger C1 block if left empty'}
                  </span>
                )}
              </div>
            </div>

            {/* Settings Row */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="text-xs flex flex-col gap-1" style={{ color: 'var(--muted)' }}>
                {zh ? '快照周期名称' : 'Snapshot Label'}
                <input
                  type="text"
                  value={periodLabel}
                  onChange={(e) => setPeriodLabel(e.target.value)}
                  className="rounded-lg border px-2.5 py-1.5 text-sm"
                  style={{ borderColor: 'var(--line)', backgroundColor: 'var(--surface)', color: 'var(--ink)' }}
                />
              </label>
              <label className="text-xs flex flex-col gap-1" style={{ color: 'var(--muted)' }}>
                {zh ? '覆盖周数估计 (若有时间戳将自动校准)' : 'Estimated Weeks Covered'}
                <input
                  type="number"
                  min={0.5}
                  step={0.5}
                  value={weeksCovered}
                  onChange={(e) => setWeeksCovered(Number(e.target.value) || 4)}
                  className="rounded-lg border px-2.5 py-1.5 text-sm font-num"
                  style={{ borderColor: 'var(--line)', backgroundColor: 'var(--surface)', color: 'var(--ink)' }}
                />
              </label>
              <label className="text-xs flex flex-col gap-1" style={{ color: 'var(--muted)' }}>
                {zh ? '最小可靠客群样本量 (MIN_N)' : 'Minimum Group Size (MIN_N)'}
                <input
                  type="number"
                  min={20}
                  step={50}
                  value={minN}
                  onChange={(e) => setMinN(Number(e.target.value) || 300)}
                  className="rounded-lg border px-2.5 py-1.5 text-sm font-num"
                  style={{ borderColor: 'var(--line)', backgroundColor: 'var(--surface)', color: 'var(--ink)' }}
                />
              </label>
            </div>

            <label className="flex items-center gap-2 text-xs" style={{ color: 'var(--muted)' }}>
              <input
                type="checkbox"
                checked={normalizeValues}
                onChange={(e) => setNormalizeValues(e.target.checked)}
              />
              {zh
                ? '自动标准化异构枚举值（例如 desktop → Internet、mobile_web/app → Mobile、true/yes → 1、Monday → Mon）'
                : 'Normalize common enum synonyms (e.g. desktop → Internet, mobile_web/app → Mobile, true/yes → 1, Monday → Mon)'}
            </label>

            {/* Column Mapper Grid */}
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider mb-2" style={{ color: 'var(--muted)' }}>
                {zh ? '核心字段映射 (14 项标准契约)' : 'Canonical Field Mapping (14 Core Columns)'}
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {REQUIRED_FIELDS.map((f) => (
                  <div
                    key={f.key}
                    className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs"
                    style={{ borderColor: mapping[f.key] ? 'var(--line)' : 'var(--bad)' }}
                  >
                    <span className="font-medium truncate">{f.label}</span>
                    <select
                      value={mapping[f.key] || ''}
                      onChange={(e) => setMapping((prev) => ({ ...prev, [f.key]: e.target.value }))}
                      className="rounded border px-2 py-1 text-xs max-w-[180px]"
                      style={{ borderColor: 'var(--line)', backgroundColor: 'var(--paper)' }}
                    >
                      <option value="">{zh ? '— 未映射 —' : '— Unmapped —'}</option>
                      {preview.headers.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider mb-2" style={{ color: 'var(--muted)' }}>
                {zh ? '可选增强遥测字段（跨设备归因 / 真实营收 / 时间戳）' : 'Optional Commercial Telemetry (Cross-Device / Exact Revenue / Timestamps)'}
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {OPTIONAL_TELEMETRY_FIELDS.map((f) => (
                  <div
                    key={f.key}
                    className="flex flex-col gap-1.5 rounded-lg border px-3 py-2 text-xs"
                    style={{ borderColor: 'var(--line)', backgroundColor: 'var(--surface-2)' }}
                  >
                    <span className="font-medium">{f.label}</span>
                    <select
                      value={mapping[f.key] || ''}
                      onChange={(e) => setMapping((prev) => ({ ...prev, [f.key]: e.target.value }))}
                      className="rounded border px-2 py-1 text-xs"
                      style={{ borderColor: 'var(--line)', backgroundColor: 'var(--surface)' }}
                    >
                      <option value="">{zh ? '— 不提供 —' : '— None —'}</option>
                      {preview.headers.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t" style={{ borderColor: 'var(--line)' }}>
              <button
                type="button"
                onClick={resetAndClose}
                className="rounded-lg border px-4 py-2 text-sm font-medium cursor-pointer"
                style={{ borderColor: 'var(--line)' }}
              >
                {zh ? '取消' : 'Cancel'}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleUploadConfirm}
                className="rounded-lg px-4 py-2 text-sm font-semibold cursor-pointer"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
              >
                {busy
                  ? zh
                    ? '正在校验与入库…'
                    : 'Validating & Importing…'
                  : zh
                  ? '导入并运行全链路诊断'
                  : 'Import & Run Full Pipeline'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
