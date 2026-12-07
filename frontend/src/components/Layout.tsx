import React, { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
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
  ShieldCheck,
  Sparkles,
  Sun,
  Target,
  Upload,
} from 'lucide-react';
import { apiFetch } from '../api/client';
import { CursorGlow } from './MotionPrimitives';
import { NavTab, useApp } from '../context/AppContext';
import { fmtInt, fmtPct } from '../utils/format';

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
  const [hoveredNav, setHoveredNav] = useState<NavTab | null>(null);
  const activeDs = datasets.find((d) => d.is_active) || datasets[0] || null;

  const navItems: Array<{ key: NavTab; label: string; icon: React.ReactNode; color: string; group: string }> = [
    { key: 'today', label: t('navToday'), icon: <ListChecks className="w-4 h-4" />, color: 'var(--accent)', group: t('navGroupDaily') },
    { key: 'explain', label: t('navExplain'), icon: <Gauge className="w-4 h-4" />, color: 'var(--accent)', group: t('navGroupDaily') },
    { key: 'campaigns', label: t('navCampaigns'), icon: <Target className="w-4 h-4" />, color: 'var(--good)', group: t('navGroupDaily') },
    { key: 'model', label: t('navModel'), icon: <Cpu className="w-4 h-4" />, color: 'var(--accent)', group: t('navGroupModel') },
    { key: 'check', label: t('navCheck'), icon: <Database className="w-4 h-4" />, color: 'var(--muted)', group: t('navGroupModel') },
    { key: 'week', label: t('navWeek'), icon: <Sparkles className="w-4 h-4" />, color: 'var(--muted)', group: t('navGroupInsights') },
    { key: 'compare', label: t('navCompare'), icon: <BarChart3 className="w-4 h-4" />, color: 'var(--muted)', group: t('navGroupInsights') },
    { key: 'lab', label: t('navLab'), icon: <FlaskConical className="w-4 h-4" />, color: 'var(--good)', group: t('navGroupInsights') },
    { key: 'copilot', label: t('navCopilot'), icon: <Bot className="w-4 h-4" />, color: 'var(--warn)', group: t('navGroupInsights') },
    { key: 'pilot', label: t('navPilot'), icon: <ClipboardCheck className="w-4 h-4" />, color: 'var(--good)', group: t('navGroupBusiness') },
    { key: 'settings', label: t('navSettings'), icon: <Settings className="w-4 h-4" />, color: 'var(--accent)', group: t('navGroupBusiness') },
  ];

  const handleActivateSnapshot = async (id: number) => {
    await apiFetch(`/api/datasets/${id}/activate`, { method: 'POST' });
    await refreshWorkspaceAndDatasets();
  };

  const roleStyle =
    'var(--accent)';

  return (
    <div className="relative min-h-screen flex flex-col md:flex-row">
      {/* Persistent Ambient Aurora Mesh + Spring Cursor Halo */}
      <div className="aurora-bg">
        <div className="aurora-orb-1" />
        <div className="aurora-orb-2" />
        <div className="aurora-orb-3" />
      </div>
      <CursorGlow />

      {/* Left Frosted Glass SaaS Sidebar */}
      <aside
        className="no-print w-full md:w-[276px] shrink-0 border-b md:border-b-0 md:border-r flex flex-col justify-between backdrop-blur-2xl z-20"
        style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--line)' }}
      >
        <div className="p-4 space-y-4">
          {/* Brand Header */}
          <div className="group flex items-center gap-3 px-1 cursor-pointer" onClick={() => setActiveTab('today')}>
            <motion.div
              whileHover={{ rotate: 14, scale: 1.1 }}
              transition={{ type: 'spring', stiffness: 420, damping: 18 }}
              className="brand-mark w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
            >
              <Plane className="w-5 h-5" />
            </motion.div>
            <div className="min-w-0">
              <div className="font-display font-extrabold text-base leading-tight truncate flex items-center gap-1.5">
                <span>FlightPulse</span>
                <span className="brand-ai">AI</span>
              </div>
              <div className="text-[11px] truncate" style={{ color: 'var(--muted)' }}>
                {t('brandSub')}
              </div>
            </div>
          </div>

          {/* Workspace: one line */}
          {workspaces.length > 0 && (
            <label className="flex items-center gap-2 px-1 text-xs">
              <span className="shrink-0" style={{ color: 'var(--muted)' }}>
                {zh ? '工作空间' : 'Workspace'}
              </span>
              <select
                value={workspace?.id || ''}
                onChange={(e) => switchWorkspace(Number(e.target.value))}
                className="min-w-0 flex-1 rounded-lg border px-2 py-1.5 text-xs font-semibold cursor-pointer"
                style={{ borderColor: 'var(--line)', backgroundColor: 'var(--surface-solid)', color: 'var(--ink)' }}
              >
                {workspaces.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </label>
          )}

          {/* Animated Navigation Menu with Gliding Hover Highlight */}
          <nav
            className="flex flex-wrap md:flex-col gap-1"
            onMouseLeave={() => setHoveredNav(null)}
          >
            {navItems.map((item, navIdx) => {
              const active = activeTab === item.key;
              const firstOfGroup = navIdx === 0 || navItems[navIdx - 1].group !== item.group;
              const isHov = hoveredNav === item.key;
              const numbered = /^(\d+)\s*·\s*(.+)$/.exec(item.label);
              const stepNo = numbered ? numbered[1] : '';
              const navText = numbered ? numbered[2] : item.label;
              return (
                <React.Fragment key={item.key}>
                {firstOfGroup && (
                  <div className="hidden md:block w-full px-3 pt-2.5 pb-0.5 text-[10.5px] font-semibold uppercase tracking-wide" style={{ color: 'var(--muted)' }}>
                    {item.group}
                  </div>
                )}
                <button
                  type="button"
                  onMouseEnter={() => setHoveredNav(item.key)}
                  onClick={() => setActiveTab(item.key)}
                  aria-current={active ? 'page' : undefined}
                  className="group relative isolate flex items-center gap-3 rounded-xl px-3 py-[7px] text-left text-xs sm:text-[13px] transition cursor-pointer"
                  style={{
                    color: active || isHov ? 'var(--ink)' : 'var(--muted)',
                    fontWeight: active ? 700 : 500,
                  }}
                >
                  <AnimatePresence>
                    {isHov && !active && (
                      <motion.div
                        layoutId="sidebarHoverPill"
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        transition={{ type: 'spring', stiffness: 450, damping: 32 }}
                        className="absolute inset-0 rounded-xl -z-10"
                        style={{ backgroundColor: 'var(--surface-2)' }}
                      />
                    )}
                  </AnimatePresence>
                  {active && (
                    <motion.div
                      layoutId="sidebarActivePill"
                      transition={{ type: 'spring', stiffness: 380, damping: 30 }}
                      className="absolute inset-0 rounded-xl -z-10 border"
                      style={{ background: 'var(--surface-2)', borderColor: 'var(--line)', boxShadow: 'inset 3px 0 0 var(--signal)' }}
                    />
                  )}
                  <span
                    className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0 transition-colors duration-200"
                    style={{
                      backgroundColor: active ? 'var(--signal)' : 'transparent',
                      color: active ? 'var(--signal-ink)' : isHov ? 'var(--ink)' : 'var(--muted)',
                    }}
                  >
                    {item.icon}
                  </span>
                  <span className="flex-1 truncate">{navText}</span>
                  <span className="w-4 text-right font-num text-[11px] shrink-0" style={{ color: 'var(--muted)' }}>
                    {stepNo}
                  </span>
                </button>
                </React.Fragment>
              );
            })}
          </nav>
        </div>

        {/* Bottom Role Switcher & User Card */}
        <div className="hidden md:block p-4 border-t space-y-3" style={{ borderColor: 'var(--line)' }}>
          {user?.is_demo && (
            <div className="space-y-1.5">
              <div className="text-xs flex items-center gap-1.5" style={{ color: 'var(--muted)' }}>
                <ShieldCheck className="w-3.5 h-3.5" />
                {t('quickRoleSwitch')}
              </div>
              <div className="grid grid-cols-3 gap-1 p-1 rounded-xl border" style={{ borderColor: 'var(--line)', backgroundColor: 'var(--surface-2)' }}>
                {(['analyst', 'approver', 'admin'] as const).map((r) => {
                  const isCurr = workspace?.role === r;
                  return (
                    <button
                      key={r}
                      type="button"
                      onClick={() => switchDemoRole(r)}
                      aria-pressed={isCurr}
                      className="relative isolate rounded-lg py-1 text-[11px] font-semibold capitalize cursor-pointer transition"
                      style={{ color: isCurr ? 'var(--accent-ink)' : 'var(--muted)' }}
                    >
                      {isCurr && (
                        <motion.div
                          layoutId="roleActivePill"
                          transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                          className="absolute inset-0 rounded-lg -z-10"
                          style={{ background: roleStyle }}
                        />
                      )}
                      {r}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex items-center justify-between gap-2 text-xs pt-1">
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className="w-8 h-8 rounded-full flex items-center justify-center font-display font-bold text-xs text-[var(--signal-ink)] bg-[var(--signal)] shrink-0"
              >
                {(user?.full_name || 'U').slice(0, 1)}
              </div>
              <div className="min-w-0">
                <div className="font-bold truncate">{user?.full_name}</div>
                <div className="text-[11px] truncate" style={{ color: 'var(--muted)' }}>
                  {user?.title}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={logout}
              title={t('signOut')}
              className="rounded-lg border p-1.5 hover:border-[var(--bad)] hover:text-[var(--bad)] transition cursor-pointer"
              style={{ borderColor: 'var(--line)' }}
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Frosted Top Utility Header */}
        <header
          className="no-print sticky top-0 z-10 border-b px-4 sm:px-7 py-3.5 flex flex-wrap items-center justify-between gap-3 backdrop-blur-xl"
          style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--line)' }}
        >
          <div>
            <div className="text-xs" style={{ color: 'var(--muted)' }}>
              {workspace?.name}
            </div>
            <h1 className="font-display text-lg sm:text-xl font-extrabold mt-0.5">{t('mainTitle')}</h1>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {datasets.length > 0 && (
              <div
                className="flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs"
                style={{ borderColor: 'var(--line)', backgroundColor: 'var(--surface-2)' }}
              >
                <Database className="w-3.5 h-3.5 shrink-0 text-[var(--ink)]" />
                <select
                  aria-label="Active dataset snapshot"
                  value={activeDs?.id || ''}
                  onChange={(e) => handleActivateSnapshot(Number(e.target.value))}
                  className="bg-transparent font-semibold max-w-[230px] truncate outline-none cursor-pointer"
                  style={{ color: 'var(--ink)' }}
                >
                  {datasets.map((d) => (
                    <option key={d.id} value={d.id} style={{ backgroundColor: 'var(--surface-solid)', color: 'var(--ink)' }}>
                      {d.name} ({fmtInt(d.usable_rows)} · {fmtPct(d.booking_rate)})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <button
              type="button"
              onClick={() => setUploadModalOpen(true)}
              className="btn-aurora inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              {t('uploadCsv')}
            </button>

            <button
              type="button"
              onClick={() => setLang(lang === 'en' ? 'zh' : 'en')}
              className="glass-card inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold cursor-pointer hover:border-[var(--accent)]"
            >
              <Globe className="w-3.5 h-3.5" />
              {lang === 'en' ? '中文' : 'EN'}
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={zh ? '切换浅色 / 深色' : 'Switch light / dark'}
              className="glass-card rounded-xl p-2 cursor-pointer hover:border-[var(--accent)]"
              title={zh ? '切换浅色 / 深色' : 'Switch light / dark'}
            >
              {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
            </button>
          </div>
        </header>

        {/* Animated Page Container */}
        <main className="flex-1 p-4 sm:p-7 max-w-[1400px] w-full mx-auto">{children}</main>

        {/* Footer Guardrail */}
        <footer
          className="border-t px-4 sm:px-7 py-3.5 text-xs backdrop-blur-md"
          style={{ borderColor: 'var(--line)', color: 'var(--muted)' }}
        >
          <div className="max-w-[1400px] mx-auto flex flex-wrap items-center justify-between gap-2">
            <span>{t('footerGuardrail')}</span>
            <span className="font-num">FlightPulse AI v2.0</span>
          </div>
        </footer>
      </div>
    </div>
  );
};
