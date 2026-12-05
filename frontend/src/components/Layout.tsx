import React, { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  BarChart3,
  Bot,
  Cpu,
  Database,
  FlaskConical,
  Globe,
  LogOut,
  Moon,
  Plane,
  Settings,
  ShieldCheck,
  Sparkles,
  Sun,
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

  const navItems: Array<{ key: NavTab; label: string; icon: React.ReactNode; color: string }> = [
    { key: 'week', label: t('navWeek'), icon: <Sparkles className="w-4 h-4" />, color: '#8b5cf6' },
    { key: 'check', label: t('navCheck'), icon: <Database className="w-4 h-4" />, color: '#06b6d4' },
    { key: 'compare', label: t('navCompare'), icon: <BarChart3 className="w-4 h-4" />, color: '#3b82f6' },
    { key: 'model', label: t('navModel'), icon: <Cpu className="w-4 h-4" />, color: '#ec4899' },
    { key: 'lab', label: t('navLab'), icon: <FlaskConical className="w-4 h-4" />, color: '#10b981' },
    { key: 'copilot', label: t('navCopilot'), icon: <Bot className="w-4 h-4" />, color: '#f59e0b' },
    { key: 'settings', label: t('navSettings'), icon: <Settings className="w-4 h-4" />, color: '#6366f1' },
  ];

  const handleActivateSnapshot = async (id: number) => {
    await apiFetch(`/api/datasets/${id}/activate`, { method: 'POST' });
    await refreshWorkspaceAndDatasets();
  };

  const roleStyle =
    workspace?.role === 'admin'
      ? 'linear-gradient(135deg, #9333ea, #ec4899)'
      : workspace?.role === 'approver'
      ? 'linear-gradient(135deg, #059669, #14b8a6)'
      : 'linear-gradient(135deg, #4f46e5, #06b6d4)';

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
          <div className="group flex items-center gap-3 px-1 cursor-pointer" onClick={() => setActiveTab('week')}>
            <motion.div
              whileHover={{ rotate: 14, scale: 1.1 }}
              transition={{ type: 'spring', stiffness: 420, damping: 18 }}
              className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 text-white"
              style={{
                background: 'linear-gradient(135deg, #4f46e5 0%, #8b5cf6 52%, #06b6d4 100%)',
                boxShadow: '0 8px 20px -4px rgba(99, 102, 241, 0.55)',
              }}
            >
              <Plane className="w-5 h-5" />
            </motion.div>
            <div className="min-w-0">
              <div className="font-display font-extrabold text-base leading-tight truncate flex items-center gap-1.5">
                <span>FlightPulse</span>
                <span className="text-gradient-brand">AI</span>
              </div>
              <div className="text-[11px] truncate" style={{ color: 'var(--muted)' }}>
                {t('brandSub')}
              </div>
            </div>
          </div>

          {/* Active Workspace & Role Pill */}
          {workspaces.length > 0 && (
            <div
              className="rounded-2xl border p-3 space-y-2"
              style={{ borderColor: 'var(--line)', backgroundColor: 'var(--surface-2)' }}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-bold uppercase tracking-wider flex items-center gap-1.5" style={{ color: 'var(--muted)' }}>
                  <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
                  {zh ? '当前工作空间' : 'Active Tenant'}
                </span>
                <span
                  className="rounded-md px-2 py-0.5 text-[10px] font-num font-bold uppercase text-white"
                  style={{ background: roleStyle }}
                >
                  {workspace?.role || 'analyst'}
                </span>
              </div>
              <select
                value={workspace?.id || ''}
                onChange={(e) => switchWorkspace(Number(e.target.value))}
                className="w-full rounded-xl border px-2.5 py-1.5 text-xs font-semibold cursor-pointer"
                style={{ borderColor: 'var(--line)', backgroundColor: 'var(--surface-solid)', color: 'var(--ink)' }}
              >
                {workspaces.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name} ({w.currency})
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Animated Navigation Menu with Gliding Hover Highlight */}
          <nav
            className="flex flex-wrap md:flex-col gap-1"
            onMouseLeave={() => setHoveredNav(null)}
          >
            {navItems.map((item) => {
              const active = activeTab === item.key;
              const isHov = hoveredNav === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onMouseEnter={() => setHoveredNav(item.key)}
                  onClick={() => setActiveTab(item.key)}
                  className="group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-left text-xs sm:text-[13.5px] transition cursor-pointer"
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
                      style={{
                        background:
                          'linear-gradient(90deg, rgba(99, 102, 241, 0.18) 0%, rgba(6, 182, 212, 0.10) 100%)',
                        borderColor: 'var(--line-strong)',
                      }}
                    />
                  )}
                  <span
                    className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0 transition-all duration-200 group-hover:scale-115 group-hover:-rotate-6"
                    style={{
                      backgroundColor: active || isHov ? item.color : 'var(--surface-2)',
                      color: active || isHov ? '#ffffff' : item.color,
                      boxShadow: active || isHov ? `0 6px 16px -2px ${item.color}95` : 'none',
                    }}
                  >
                    {item.icon}
                  </span>
                  <span className="truncate transition-transform duration-200 group-hover:translate-x-0.5">
                    {item.label}
                  </span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Bottom Role Switcher & User Card */}
        <div className="hidden md:block p-4 border-t space-y-3" style={{ borderColor: 'var(--line)' }}>
          {user?.is_demo && (
            <div className="space-y-1.5">
              <div className="text-[10px] font-bold uppercase tracking-wider flex items-center gap-1" style={{ color: 'var(--muted)' }}>
                <ShieldCheck className="w-3.5 h-3.5 text-indigo-400" />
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
                      className="relative rounded-lg py-1 text-[11px] font-bold capitalize cursor-pointer transition"
                      style={{ color: isCurr ? '#ffffff' : 'var(--muted)' }}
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
                className="w-8 h-8 rounded-full flex items-center justify-center font-display font-bold text-xs text-white shrink-0"
                style={{ background: roleStyle }}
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
              className="rounded-lg border p-1.5 hover:border-rose-400 hover:text-rose-400 transition cursor-pointer"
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
            <div className="text-[11px] font-bold uppercase tracking-wider flex items-center gap-1.5" style={{ color: 'var(--accent)' }}>
              <Sparkles className="w-3 h-3" />
              {t('weeklyEyebrow')} · {workspace?.name}
            </div>
            <h1 className="font-display text-lg sm:text-xl font-extrabold mt-0.5">{t('mainTitle')}</h1>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {datasets.length > 0 && (
              <div
                className="flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs"
                style={{ borderColor: 'var(--line)', backgroundColor: 'var(--surface-2)' }}
              >
                <Database className="w-3.5 h-3.5 shrink-0 text-cyan-400" />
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
              <Globe className="w-3.5 h-3.5 text-indigo-400" />
              {lang === 'en' ? '中文' : 'EN'}
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle theme"
              className="glass-card rounded-xl p-2 cursor-pointer hover:border-[var(--accent)]"
              title="Switch Dark Aurora / Light Glass"
            >
              {theme === 'light' ? <Moon className="w-4 h-4 text-indigo-500" /> : <Sun className="w-4 h-4 text-amber-400" />}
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
            <span className="font-num font-semibold text-gradient-brand">FlightPulse AI v2.0</span>
          </div>
        </footer>
      </div>
    </div>
  );
};
