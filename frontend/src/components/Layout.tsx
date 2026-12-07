import React from 'react';
import { motion } from 'framer-motion';
import {
  BarChart3,
  Bot,
  ClipboardCheck,
  Cpu,
  Database,
  FlaskConical,
  Gauge,
  Globe,
  ListChecks,
  LogOut,
  Moon,
  Plane,
  Settings,
  Sparkles,
  Sun,
  Target,
  Upload,
} from 'lucide-react';
import { apiFetch } from '../api/client';
import { NavTab, useApp } from '../context/AppContext';
import { fmtInt, fmtPct } from '../utils/format';

const ROLE_GRAD: Record<string, string> = {
  analyst: 'linear-gradient(135deg, #4f7bff, #3456f3)',
  approver: 'linear-gradient(135deg, #9b5cff, #6a4bff)',
  admin: 'linear-gradient(135deg, #16c6b8, #0e9e93)',
};

export const Layout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    user,
    workspaces,
    workspace,
    datasets,
    activeTab,
    setActiveTab,
    lang,
    setLang,
    t,
    theme,
    toggleTheme,
    setUploadModalOpen,
    switchDemoRole,
    switchWorkspace,
    refreshWorkspaceAndDatasets,
    logout,
  } = useApp();

  const zh = lang === 'zh';
  const activeDs = datasets.find((d) => d.is_active) || datasets[0] || null;
  const role = workspace?.role || 'analyst';
  const roleLabel = (r: string) =>
    zh ? ({ analyst: '分析师', approver: '负责人', admin: '管理员' } as Record<string, string>)[r] || r : ({ analyst: 'Analyst', approver: 'Approver', admin: 'Admin' } as Record<string, string>)[r] || r;

  const navItems: Array<{ key: NavTab; label: string; icon: React.ReactNode; group: string }> = [
    { key: 'today', label: t('navToday'), icon: <ListChecks className="w-[18px] h-[18px]" />, group: t('navGroupDaily') },
    { key: 'explain', label: t('navExplain'), icon: <Gauge className="w-[18px] h-[18px]" />, group: t('navGroupDaily') },
    { key: 'campaigns', label: t('navCampaigns'), icon: <Target className="w-[18px] h-[18px]" />, group: t('navGroupDaily') },
    { key: 'model', label: t('navModel'), icon: <Cpu className="w-[18px] h-[18px]" />, group: t('navGroupModel') },
    { key: 'check', label: t('navCheck'), icon: <Database className="w-[18px] h-[18px]" />, group: t('navGroupModel') },
    { key: 'week', label: t('navWeek'), icon: <Sparkles className="w-[18px] h-[18px]" />, group: t('navGroupInsights') },
    { key: 'compare', label: t('navCompare'), icon: <BarChart3 className="w-[18px] h-[18px]" />, group: t('navGroupInsights') },
    { key: 'lab', label: t('navLab'), icon: <FlaskConical className="w-[18px] h-[18px]" />, group: t('navGroupInsights') },
    { key: 'copilot', label: t('navCopilot'), icon: <Bot className="w-[18px] h-[18px]" />, group: t('navGroupInsights') },
    { key: 'pilot', label: t('navPilot'), icon: <ClipboardCheck className="w-[18px] h-[18px]" />, group: t('navGroupBusiness') },
    { key: 'settings', label: t('navSettings'), icon: <Settings className="w-[18px] h-[18px]" />, group: t('navGroupBusiness') },
  ];

  const handleActivateSnapshot = async (id: number) => {
    await apiFetch(`/api/datasets/${id}/activate`, { method: 'POST' });
    await refreshWorkspaceAndDatasets();
  };

  return (
    <div className="relative min-h-screen flex flex-col md:flex-row">
      {/* Floating sidebar */}
      <aside
        className="no-print md:sticky md:top-3 m-3 md:mr-0 md:w-[256px] md:h-[calc(100vh-24px)] shrink-0 rounded-[24px] border flex flex-col z-20 backdrop-blur-xl"
        style={{
          backgroundColor: 'color-mix(in srgb, var(--surface-solid) 78%, transparent)',
          borderColor: 'color-mix(in srgb, var(--ink) 6%, transparent)',
          boxShadow: 'var(--card-hover-shadow)',
        }}
      >
        <div className="px-5 pt-5 pb-2">
          <button type="button" className="group flex items-center gap-2.5 cursor-pointer" onClick={() => setActiveTab('today')}>
            <span className="brand-mark w-9 h-9 rounded-xl flex items-center justify-center transition-transform duration-500 group-hover:-rotate-12">
              <Plane className="w-[18px] h-[18px]" />
            </span>
            <span className="text-left">
              <span className="flex items-center gap-1.5 font-display font-bold text-[18px] leading-none">
                FlightPulse <span className="brand-ai">AI</span>
              </span>
              <span className="block text-[11px] mt-1" style={{ color: 'var(--muted)' }}>
                {t('brandSub')}
              </span>
            </span>
          </button>
          {workspaces.length > 1 && (
            <select
              value={workspace?.id || ''}
              onChange={(e) => switchWorkspace(Number(e.target.value))}
              className="mt-4 w-full rounded-xl border px-2.5 py-1.5 text-xs font-semibold cursor-pointer"
              style={{ borderColor: 'var(--line)', backgroundColor: 'var(--surface-solid)', color: 'var(--ink)' }}
              aria-label={zh ? '工作空间' : 'Workspace'}
            >
              {workspaces.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
          )}
        </div>

        <nav className="flex-1 overflow-y-auto px-3 pb-3 flex flex-wrap md:flex-col md:flex-nowrap gap-0.5">
          {navItems.map((item, i) => {
            const active = activeTab === item.key;
            const first = i === 0 || navItems[i - 1].group !== item.group;
            const m = /^(\d+)\s*·\s*(.+)$/.exec(item.label);
            const step = m ? m[1] : '';
            const text = m ? m[2] : item.label;
            return (
              <React.Fragment key={item.key}>
                {first && (
                  <div className="hidden md:block w-full px-3 pt-4 pb-1.5 text-[11.5px] font-semibold" style={{ color: 'var(--subtle)' }}>
                    {item.group}
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => setActiveTab(item.key)}
                  aria-current={active ? 'page' : undefined}
                  className="group relative isolate flex items-center gap-3 rounded-xl px-3 py-[8px] text-left text-[13.5px] cursor-pointer"
                  style={{ color: active ? 'var(--accent-d)' : 'var(--muted)', fontWeight: active ? 650 : 500 }}
                >
                  {active && (
                    <motion.span
                      layoutId="navActive"
                      transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                      className="absolute inset-0 -z-10 rounded-xl"
                      style={{ background: 'var(--grad-soft)', boxShadow: 'inset 0 0 0 1px rgba(52, 86, 243, 0.14), 0 6px 16px -10px rgba(52, 86, 243, 0.55)' }}
                    />
                  )}
                  <span
                    className="shrink-0 transition-transform duration-500 group-hover:-translate-y-0.5 group-hover:-rotate-6"
                    style={{ color: active ? 'var(--accent)' : 'var(--subtle)' }}
                  >
                    {item.icon}
                  </span>
                  <span className="flex-1 truncate group-hover:text-[var(--ink)]">{text}</span>
                  {step && (
                    <span
                      className="w-5 h-5 rounded-full text-[10.5px] font-bold flex items-center justify-center shrink-0"
                      style={{ background: active ? 'var(--grad)' : 'var(--surface-2)', color: active ? '#fff' : 'var(--subtle)' }}
                    >
                      {step}
                    </span>
                  )}
                </button>
              </React.Fragment>
            );
          })}
        </nav>

        <div className="hidden md:block p-3 border-t space-y-2.5" style={{ borderColor: 'var(--line)' }}>
          {user?.is_demo && (
            <div className="grid grid-cols-3 gap-1 p-1 rounded-xl" style={{ backgroundColor: 'var(--surface-2)' }}>
              {(['analyst', 'approver', 'admin'] as const).map((r) => {
                const cur = role === r;
                return (
                  <button
                    key={r}
                    type="button"
                    onClick={() => switchDemoRole(r)}
                    aria-pressed={cur}
                    className="relative isolate rounded-lg py-1 text-[11px] font-semibold cursor-pointer"
                    style={{ color: cur ? 'var(--ink)' : 'var(--muted)' }}
                  >
                    {cur && (
                      <motion.span
                        layoutId="roleActive"
                        transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                        className="absolute inset-0 -z-10 rounded-lg"
                        style={{ backgroundColor: 'var(--surface-solid)', boxShadow: 'var(--card-shadow), 0 1px 4px rgba(13,20,38,0.08)' }}
                      />
                    )}
                    {roleLabel(r)}
                  </button>
                );
              })}
            </div>
          )}
          <div className="flex items-center justify-between gap-2 px-1">
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                className="w-9 h-9 rounded-full flex items-center justify-center text-xs font-bold text-white shrink-0"
                style={{ background: ROLE_GRAD[role], boxShadow: '0 0 0 3px var(--surface-solid), 0 4px 10px -4px rgba(13,20,38,0.4)' }}
              >
                {(user?.full_name || 'U')
                  .split(' ')
                  .map((s) => s[0])
                  .join('')
                  .slice(0, 2)}
              </span>
              <span className="min-w-0">
                <span className="block text-[13px] font-semibold truncate">{user?.full_name}</span>
                <span className="block text-[11px] truncate" style={{ color: 'var(--muted)' }}>
                  {roleLabel(role)} · {user?.title}
                </span>
              </span>
            </div>
            <button
              type="button"
              onClick={logout}
              title={t('signOut')}
              aria-label={t('signOut')}
              className="rounded-lg p-1.5 cursor-pointer transition hover:bg-[var(--surface-2)]"
              style={{ color: 'var(--muted)' }}
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="no-print px-4 sm:px-8 pt-5 pb-1 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-[12.5px]" style={{ color: 'var(--muted)' }}>
            <span className="demo-dot" />
            {user?.is_demo
              ? zh
                ? `演示环境 · 英航公开样本数据 · ${user?.full_name}（${roleLabel(role)}）`
                : `Demo environment · public British Airways sample · ${user?.full_name} (${roleLabel(role)})`
              : `${workspace?.name} · ${user?.full_name} (${roleLabel(role)})`}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {datasets.length > 0 && (
              <label className="btn-ghost flex items-center gap-2 rounded-xl px-3 py-1.5 text-xs cursor-pointer">
                <Database className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent)' }} />
                <select
                  aria-label={zh ? '当前数据' : 'Active dataset'}
                  value={activeDs?.id || ''}
                  onChange={(e) => handleActivateSnapshot(Number(e.target.value))}
                  className="bg-transparent font-semibold max-w-[230px] truncate outline-none cursor-pointer border-0 p-0"
                  style={{ color: 'var(--ink)', boxShadow: 'none' }}
                >
                  {datasets.map((d) => (
                    <option key={d.id} value={d.id} style={{ backgroundColor: 'var(--surface-solid)', color: 'var(--ink)' }}>
                      {d.name} ({fmtInt(d.usable_rows)} · {fmtPct(d.booking_rate)})
                    </option>
                  ))}
                </select>
              </label>
            )}
            <button type="button" onClick={() => setUploadModalOpen(true)} className="btn-ghost inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              {t('uploadCsv')}
            </button>
            <button type="button" onClick={() => setLang(lang === 'en' ? 'zh' : 'en')} className="btn-ghost inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold cursor-pointer">
              <Globe className="w-3.5 h-3.5" />
              {lang === 'en' ? '中文' : 'EN'}
            </button>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={zh ? '切换浅色 / 深色' : 'Switch light / dark'}
              title={zh ? '切换浅色 / 深色' : 'Switch light / dark'}
              className="btn-ghost rounded-xl p-2 cursor-pointer"
            >
              {theme === 'light' ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
            </button>
          </div>
        </header>

        <main className="flex-1 px-4 sm:px-8 pt-4 pb-8 max-w-[1400px] w-full">{children}</main>

        <footer className="no-print px-4 sm:px-8 pb-5 text-[11.5px] flex flex-wrap justify-between gap-2" style={{ color: 'var(--subtle)' }}>
          <span>{t('footerGuardrail')}</span>
          <span>FlightPulse AI · v3.0</span>
        </footer>
      </div>
    </div>
  );
};
