import React, { useEffect, useState } from 'react';
import { Building2, CheckCircle2, KeyRound, Plus, Shield, Wifi } from 'lucide-react';
import { apiFetch } from '../api/client';
import { SpotlightCard } from '../components/MotionPrimitives';
import { useApp } from '../context/AppContext';

const PROVIDER_DEFAULTS: Record<string, { model: string; baseUrl: string }> = {
  gemini: { model: 'gemini-flash-latest', baseUrl: '' },
  openai: { model: 'gpt-4o-mini', baseUrl: 'https://api.openai.com/v1' },
  anthropic: { model: 'claude-3-5-sonnet-latest', baseUrl: '' },
  deepseek: { model: 'deepseek-chat', baseUrl: 'https://api.deepseek.com/v1' },
  openai_compatible: { model: 'gpt-4o-mini', baseUrl: 'https://openrouter.ai/api/v1' },
};

export const SettingsPage: React.FC = () => {
  const { workspace, refreshWorkspaceAndDatasets, showToast, lang, switchWorkspace } = useApp();
  const zh = lang === 'zh';

  const [wsName, setWsName] = useState('');
  const [currency, setCurrency] = useState('USD');
  const [aov, setAov] = useState(420);
  const [margin, setMargin] = useState(12);

  const [provider, setProvider] = useState('gemini');
  const [modelName, setModelName] = useState('gemini-flash-latest');
  const [baseUrl, setBaseUrl] = useState('');
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [testResult, setTestResult] = useState<any>(null);
  const [testing, setTesting] = useState(false);

  const [newWsName, setNewWsName] = useState('');
  const [auditLogs, setAuditLogs] = useState<any[]>([]);

  useEffect(() => {
    if (workspace) {
      setWsName(workspace.name);
      setCurrency(workspace.currency);
      setAov(workspace.avg_booking_value);
      setMargin(workspace.gross_margin_pct);
      const p = workspace.llm.configured_provider || workspace.llm.effective_provider || 'gemini';
      setProvider(p);
      setModelName(workspace.llm.configured_model || workspace.llm.effective_model || PROVIDER_DEFAULTS[p]?.model || '');
      setBaseUrl(workspace.llm.configured_base_url || PROVIDER_DEFAULTS[p]?.baseUrl || '');
    }
    apiFetch('/api/workspaces/audit-logs?limit=40')
      .then(setAuditLogs)
      .catch(() => {});
  }, [workspace]);

  const handleSaveEconomics = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/workspaces/current', {
        method: 'PATCH',
        body: JSON.stringify({
          name: wsName,
          currency,
          avg_booking_value: aov,
          gross_margin_pct: margin,
        }),
      });
      await refreshWorkspaceAndDatasets();
      showToast(zh ? '工作空间经营与财务参数已保存' : 'Workspace economics saved');
    } catch (ex: any) {
      showToast(ex.message || 'Save failed');
    }
  };

  const handleProviderChange = (nextProv: string) => {
    setProvider(nextProv);
    const def = PROVIDER_DEFAULTS[nextProv];
    if (def) {
      setModelName(def.model);
      setBaseUrl(def.baseUrl);
    }
  };

  const handleSaveLlm = async (clearKey = false) => {
    try {
      const payload: Record<string, any> = {
        llm_provider: provider,
        llm_model: modelName,
        llm_base_url: baseUrl,
      };
      if (clearKey) {
        payload.llm_api_key = '';
      } else if (apiKeyInput.trim()) {
        payload.llm_api_key = apiKeyInput.trim();
      }
      await apiFetch('/api/workspaces/current', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      setApiKeyInput('');
      await refreshWorkspaceAndDatasets();
      showToast(
        clearKey
          ? zh
            ? '已清除自定义 Key，恢复内置确定性统计 Agent'
            : 'Cleared workspace API key; using Built-in Statistical Agent'
          : zh
          ? '大模型网关配置已加密保存'
          : 'AI Gateway configuration saved securely'
      );
    } catch (ex: any) {
      showToast(ex.message || 'Failed to save LLM settings');
    }
  };

  const handleTestConnection = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await apiFetch('/api/agent/test-connection', {
        method: 'POST',
        body: JSON.stringify({
          provider,
          model: modelName,
          base_url: baseUrl || undefined,
          api_key: apiKeyInput.trim() || undefined,
        }),
      });
      setTestResult(res);
    } catch (ex: any) {
      setTestResult({ ok: false, message: ex.message });
    } finally {
      setTesting(false);
    }
  };

  const handleCreateNewWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newWsName.trim()) return;
    try {
      const created = await apiFetch('/api/workspaces', {
        method: 'POST',
        body: JSON.stringify({
          name: newWsName.trim(),
          currency,
          avg_booking_value: aov,
          gross_margin_pct: margin,
        }),
      });
      setNewWsName('');
      await switchWorkspace(created.id);
      window.location.reload();
    } catch (ex: any) {
      showToast(ex.message || 'Failed to create workspace');
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <SpotlightCard className="lg:col-span-5 p-6">
          <form onSubmit={handleSaveEconomics} className="space-y-4">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl flex items-center justify-center text-white" style={{ background: 'linear-gradient(135deg, #06b6d4, #3b82f6)' }}>
                <Building2 className="w-5 h-5" />
              </div>
              <div>
                <h2 className="font-display text-lg font-extrabold">
                  {zh ? '旅行社经营与客单价配置' : 'Agency Economics & Valuation'}
                </h2>
                <p className="text-xs" style={{ color: 'var(--muted)' }}>
                  {zh ? '测算月度潜在交易额 (GBV) 与毛利敞口' : 'Estimates Monthly GBV & Net Margin at Stake'}
                </p>
              </div>
            </div>

            <label className="block text-xs space-y-1.5">
              <span className="font-semibold" style={{ color: 'var(--muted)' }}>{zh ? '旅行社空间名称' : 'Workspace Name'}</span>
              <input
                type="text"
                value={wsName}
                onChange={(e) => setWsName(e.target.value)}
                className="w-full rounded-xl border px-3.5 py-2 text-sm"
                style={{ borderColor: 'var(--line)', backgroundColor: 'var(--surface-solid)' }}
              />
            </label>

            <div className="grid grid-cols-3 gap-2.5">
              <label className="block text-xs space-y-1.5">
                <span className="font-semibold" style={{ color: 'var(--muted)' }}>{zh ? '币种' : 'Currency'}</span>
                <select
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                  className="w-full rounded-xl border px-2.5 py-2 text-sm font-num"
                  style={{ borderColor: 'var(--line)', backgroundColor: 'var(--surface-solid)' }}
                >
                  {['USD', 'EUR', 'GBP', 'CNY', 'JPY', 'SGD', 'AUD'].map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block text-xs space-y-1.5">
                <span className="font-semibold" style={{ color: 'var(--muted)' }}>{zh ? '客单价 (AOV)' : 'Avg Order Val'}</span>
                <input
                  type="number"
                  min={10}
                  value={aov}
                  onChange={(e) => setAov(Number(e.target.value) || 420)}
                  className="w-full rounded-xl border px-2.5 py-2 text-sm font-num"
                  style={{ borderColor: 'var(--line)', backgroundColor: 'var(--surface-solid)' }}
                />
              </label>

              <label className="block text-xs space-y-1.5">
                <span className="font-semibold" style={{ color: 'var(--muted)' }}>{zh ? '毛利率 (%)' : 'Margin %'}</span>
                <input
                  type="number"
                  min={1}
                  max={100}
                  step={0.5}
                  value={margin}
                  onChange={(e) => setMargin(Number(e.target.value) || 12)}
                  className="w-full rounded-xl border px-2.5 py-2 text-sm font-num"
                  style={{ borderColor: 'var(--line)', backgroundColor: 'var(--surface-solid)' }}
                />
              </label>
            </div>

            <button type="submit" className="btn-aurora rounded-xl px-4 py-2.5 text-xs font-bold cursor-pointer">
              {zh ? '保存经营参数' : 'Save Workspace Economics'}
            </button>
          </form>
        </SpotlightCard>

        <SpotlightCard delay={0.08} className="lg:col-span-7 p-6 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl flex items-center justify-center text-white" style={{ background: 'linear-gradient(135deg, #6366f1, #a855f7)' }}>
                <KeyRound className="w-5 h-5" />
              </div>
              <div>
                <h2 className="font-display text-lg font-extrabold">
                  {zh ? '统一多模型 AI Agent 网关' : 'Unified Multi-Provider AI Agent Gateway'}
                </h2>
                <p className="text-xs" style={{ color: 'var(--muted)' }}>
                  {zh
                    ? '支持 Gemini / OpenAI / Claude / DeepSeek；无 Key 时自动降级内置统计工具链 Agent'
                    : 'Supports Gemini, OpenAI, Claude, DeepSeek, or custom endpoints with zero-key statistical fallback'}
                </p>
              </div>
            </div>

            {workspace?.llm.has_workspace_key && (
              <span className="rounded-full px-2.5 py-0.5 text-xs font-num font-bold" style={{ backgroundColor: 'var(--good-soft)', color: 'var(--good)' }}>
                Key: {workspace.llm.masked_workspace_key}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="text-xs space-y-1.5">
              <span className="font-semibold" style={{ color: 'var(--muted)' }}>{zh ? '大模型服务商' : 'LLM Provider'}</span>
              <select
                value={provider}
                onChange={(e) => handleProviderChange(e.target.value)}
                className="w-full rounded-xl border px-3.5 py-2 text-sm"
                style={{ borderColor: 'var(--line)', backgroundColor: 'var(--surface-solid)' }}
              >
                <option value="gemini">Google Gemini API</option>
                <option value="openai">OpenAI API</option>
                <option value="anthropic">Anthropic Claude API</option>
                <option value="deepseek">DeepSeek API</option>
                <option value="openai_compatible">OpenAI-Compatible (OpenRouter / Ollama / Qwen)</option>
              </select>
            </label>

            <label className="text-xs space-y-1.5">
              <span className="font-semibold" style={{ color: 'var(--muted)' }}>{zh ? '模型名称 (Model ID)' : 'Model Identifier'}</span>
              <input
                type="text"
                value={modelName}
                onChange={(e) => setModelName(e.target.value)}
                className="w-full rounded-xl border px-3.5 py-2 text-sm font-num"
                style={{ borderColor: 'var(--line)', backgroundColor: 'var(--surface-solid)' }}
              />
            </label>
          </div>

          {(provider === 'openai' || provider === 'deepseek' || provider === 'openai_compatible') && (
            <label className="block text-xs space-y-1.5">
              <span className="font-semibold" style={{ color: 'var(--muted)' }}>Base URL</span>
              <input
                type="text"
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder="https://api.openai.com/v1"
                className="w-full rounded-xl border px-3.5 py-2 text-sm font-num"
                style={{ borderColor: 'var(--line)', backgroundColor: 'var(--surface-solid)' }}
              />
            </label>
          )}

          <label className="block text-xs space-y-1.5">
            <span className="font-semibold" style={{ color: 'var(--muted)' }}>
              {zh ? 'API Key（服务端存储，不在前端明文回显）' : 'API Key (stored server-side; leave blank to keep current)'}
            </span>
            <input
              type="password"
              value={apiKeyInput}
              onChange={(e) => setApiKeyInput(e.target.value)}
              placeholder="sk-... / AIza..."
              className="w-full rounded-xl border px-3.5 py-2 text-sm font-num"
              style={{ borderColor: 'var(--line)', backgroundColor: 'var(--surface-solid)' }}
            />
          </label>

          {testResult && (
            <div
              className="rounded-xl p-3 text-xs font-medium flex items-center gap-2"
              style={{
                backgroundColor: testResult.ok ? 'var(--good-soft)' : 'var(--info-soft)',
                color: testResult.ok ? 'var(--good)' : 'var(--info)',
              }}
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{testResult.message}</span>
            </div>
          )}

          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={() => handleSaveLlm(false)}
              className="btn-aurora rounded-xl px-4 py-2.5 text-xs font-bold cursor-pointer"
            >
              {zh ? '保存 AI 网关配置' : 'Save AI Gateway'}
            </button>

            <button
              type="button"
              disabled={testing}
              onClick={handleTestConnection}
              className="glass-card inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2.5 text-xs font-bold cursor-pointer hover:border-[var(--accent)]"
            >
              <Wifi className="w-3.5 h-3.5 text-cyan-400" />
              {testing ? (zh ? '测试连通性…' : 'Pinging…') : zh ? '测试连接' : 'Test Connection'}
            </button>

            {workspace?.llm.has_workspace_key && (
              <button
                type="button"
                onClick={() => handleSaveLlm(true)}
                className="rounded-xl border px-3 py-2 text-xs font-bold cursor-pointer"
                style={{ borderColor: 'var(--line)', color: 'var(--muted)' }}
              >
                {zh ? '清除密钥' : 'Clear Saved Key'}
              </button>
            )}
          </div>
        </SpotlightCard>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <SpotlightCard delay={0.14} className="lg:col-span-5 p-6 space-y-4">
          <h3 className="font-display text-lg font-extrabold">
            {zh ? '团队成员与 RBAC 角色矩阵' : 'Team Members & RBAC Roles'}
          </h3>
          <div className="space-y-2">
            {(workspace?.team || []).map((m) => (
              <div
                key={m.user_id}
                className="flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-xs"
                style={{ borderColor: 'var(--line)', backgroundColor: 'var(--surface-2)' }}
              >
                <div>
                  <div className="font-bold">{m.full_name}</div>
                  <div style={{ color: 'var(--muted)' }}>
                    {m.title} · {m.email}
                  </div>
                </div>
                <span className="rounded-md px-2.5 py-0.5 font-num font-bold uppercase text-[10px] text-white" style={{ background: 'linear-gradient(135deg, #4f46e5, #06b6d4)' }}>
                  {m.role}
                </span>
              </div>
            ))}
          </div>

          <form onSubmit={handleCreateNewWorkspace} className="pt-3 border-t space-y-2" style={{ borderColor: 'var(--line)' }}>
            <div className="text-xs font-bold">{zh ? '新建独立旅行社工作空间（多租户隔离）' : 'Provision New Isolated OTA Workspace'}</div>
            <div className="flex gap-2">
              <input
                type="text"
                placeholder={zh ? '新旅行社名称，如 Pacific Wings OTA' : 'New agency name, e.g. Pacific Wings OTA'}
                value={newWsName}
                onChange={(e) => setNewWsName(e.target.value)}
                className="flex-1 rounded-xl border px-3.5 py-2 text-xs"
                style={{ borderColor: 'var(--line)', backgroundColor: 'var(--surface-solid)' }}
              />
              <button
                type="submit"
                className="btn-aurora inline-flex items-center gap-1 rounded-xl px-3.5 py-2 text-xs font-bold cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> {zh ? '新建' : 'Create'}
              </button>
            </div>
          </form>
        </SpotlightCard>

        <SpotlightCard delay={0.18} className="lg:col-span-7 p-6 space-y-3">
          <div className="flex items-center gap-2">
            <Shield className="w-5 h-5 text-emerald-400" />
            <h3 className="font-display text-lg font-extrabold">
              {zh ? '不可篡改操作与审批审计日志' : 'Immutable Governance & Approval Audit Log'}
            </h3>
          </div>

          <div className="max-h-72 overflow-y-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b uppercase" style={{ borderColor: 'var(--line)', color: 'var(--muted)' }}>
                  <th className="py-2 text-left">{zh ? '时间' : 'Timestamp'}</th>
                  <th className="py-2 text-left">{zh ? '执行人' : 'Actor'}</th>
                  <th className="py-2 text-left">{zh ? '事件' : 'Action'}</th>
                  <th className="py-2 text-left">{zh ? '详情' : 'Detail'}</th>
                </tr>
              </thead>
              <tbody>
                {auditLogs.map((l) => (
                  <tr key={l.id} className="border-b last:border-0 hover:bg-indigo-500/5 transition" style={{ borderColor: 'var(--line)' }}>
                    <td className="py-2 font-num whitespace-nowrap" style={{ color: 'var(--muted)' }}>
                      {l.created_at ? l.created_at.slice(0, 19).replace('T', ' ') : '—'}
                    </td>
                    <td className="py-2 whitespace-nowrap font-medium">
                      {l.actor_name}{' '}
                      <span className="text-[10px]" style={{ color: 'var(--muted)' }}>
                        ({l.actor_role})
                      </span>
                    </td>
                    <td className="py-2 font-num font-bold text-cyan-400">
                      {l.action}
                    </td>
                    <td className="py-2" style={{ color: 'var(--muted)' }}>
                      {l.detail}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SpotlightCard>
      </div>
    </div>
  );
};
