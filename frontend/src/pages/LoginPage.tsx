import React, { useState } from 'react';
import { motion } from 'framer-motion';
import {
  Activity,
  ArrowRight,
  CheckCircle2,
  Cpu,
  Globe,
  Lock,
  Moon,
  Plane,
  ShieldCheck,
  Sparkles,
  Sun,
  TrendingUp,
} from 'lucide-react';
import { apiFetch } from '../api/client';
import { CursorGlow, SpotlightCard } from '../components/MotionPrimitives';
import { useApp } from '../context/AppContext';

export const LoginPage: React.FC = () => {
  const { loginWithToken, switchDemoRole, lang, setLang, theme, toggleTheme } = useApp();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('growth@skypath-ota.com');
  const [password, setPassword] = useState('demo1234');
  const [fullName, setFullName] = useState('');
  const [title, setTitle] = useState('Growth Product Manager');
  const [workspaceName, setWorkspaceName] = useState('Horizon Travel OTA');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const zh = lang === 'zh';

  const handleQuickDemo = async (role: 'analyst' | 'approver' | 'admin') => {
    setBusy(true);
    setErr(null);
    try {
      await switchDemoRole(role);
    } catch (e: any) {
      setErr(e.message || 'Demo login failed');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      if (mode === 'login') {
        const res = await apiFetch('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email, password }),
        });
        await loginWithToken(res);
      } else {
        const res = await apiFetch('/api/auth/register', {
          method: 'POST',
          body: JSON.stringify({
            email,
            password,
            full_name: fullName,
            title,
            workspace_name: workspaceName,
          }),
        });
        await loginWithToken(res);
      }
    } catch (ex: any) {
      setErr(ex.message || 'Authentication failed');
    } finally {
      setBusy(false);
    }
  };

  const roleCards = [
    {
      role: 'analyst' as const,
      badge: 'ANALYST',
      accentGrad: 'linear-gradient(135deg, #4f46e5, #06b6d4)',
      glowColor: 'rgba(79, 70, 229, 0.22)',
      title: zh ? '增长产品经理' : 'Growth Manager',
      desc: zh ? '多维漏斗探索、AI 工具链调研、起草实验简报' : 'Explore funnels, run AI tool agent & draft briefs',
      cta: zh ? '以 Alex 身份进入' : 'Enter as Alex',
    },
    {
      role: 'approver' as const,
      badge: 'APPROVER',
      accentGrad: 'linear-gradient(135deg, #059669, #14b8a6)',
      glowColor: 'rgba(16, 185, 129, 0.22)',
      title: zh ? '电商业务负责人' : 'E-Commerce Lead',
      desc: zh ? '签批实验方案、监测流量冲突与 SRM 统计检验' : 'Sign off briefs, govern conflicts & verify SRM',
      cta: zh ? '以 Sarah 身份进入' : 'Enter as Sarah',
    },
    {
      role: 'admin' as const,
      badge: 'ADMIN',
      accentGrad: 'linear-gradient(135deg, #9333ea, #ec4899)',
      glowColor: 'rgba(147, 51, 234, 0.22)',
      title: zh ? '平台与算法管理员' : 'Platform Admin',
      desc: zh ? '在线重训随机森林、配置多模型网关与审计追踪' : 'Retrain ML models, manage LLM keys & audit trail',
      cta: zh ? '以 Admin 身份进入' : 'Enter as Admin',
    },
  ];

  return (
    <div className="relative min-h-screen flex flex-col justify-between p-4 sm:p-8">
      {/* Ambient Animated Aurora Mesh + Cursor Halo */}
      <div className="aurora-bg">
        <div className="aurora-orb-1" />
        <div className="aurora-orb-2" />
        <div className="aurora-orb-3" />
      </div>
      <CursorGlow />

      {/* Top Bar */}
      <motion.div
        initial={{ opacity: 0, y: -12 }}
        animate={{ opacity: 1, y: 0 }}
        className="max-w-6xl w-full mx-auto flex justify-between items-center"
      >
        <div className="flex items-center gap-3">
          <div
            className="w-10 h-10 rounded-xl flex items-center justify-center shadow-lg"
            style={{
              background: 'linear-gradient(135deg, #4f46e5 0%, #8b5cf6 50%, #06b6d4 100%)',
              color: '#ffffff',
              boxShadow: '0 8px 20px -4px rgba(99, 102, 241, 0.55)',
            }}
          >
            <Plane className="w-5 h-5" />
          </div>
          <div>
            <span className="font-display font-extrabold text-lg tracking-tight">FlightPulse AI</span>
            <span className="hidden sm:inline-block ml-2 rounded-full px-2 py-0.5 text-[10px] font-num font-semibold" style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}>
              v2.0 ENTERPRISE
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setLang(lang === 'en' ? 'zh' : 'en')}
            className="glass-card inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold cursor-pointer hover:border-[var(--accent)]"
          >
            <Globe className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
            {lang === 'en' ? '切换中文' : 'English'}
          </button>
          <button
            type="button"
            onClick={toggleTheme}
            className="glass-card rounded-xl p-2 cursor-pointer hover:border-[var(--accent)]"
            title="Toggle Aurora Dark / Light Glass"
          >
            {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4 text-amber-400" />}
          </button>
        </div>
      </motion.div>

      {/* Main Grid */}
      <div className="max-w-6xl w-full mx-auto my-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
        {/* Left Hero & 1-Click Role Cards */}
        <div className="lg:col-span-7 space-y-6">
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45 }}
            className="space-y-4"
          >
            <div className="inline-flex items-center gap-2 rounded-full border px-3.5 py-1 text-xs font-semibold backdrop-blur-md" style={{ borderColor: 'var(--line-strong)', backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}>
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
              </span>
              <Sparkles className="w-3.5 h-3.5" />
              {zh ? 'AI 机票转化智能与受控实验决策引擎' : 'OTA Conversion Intelligence & Experimentation Copilot'}
            </div>

            <h1 className="font-display text-3xl sm:text-5xl font-extrabold leading-[1.15]">
              {zh ? (
                <>
                  用可复核的数据与实验，回答
                  <span className="block text-gradient-brand mt-1">“下一步该改哪个结账环节？”</span>
                </>
              ) : (
                <>
                  Turn raw flight funnels into{' '}
                  <span className="text-gradient-brand">verified A/B experiments.</span>
                </>
              )}
            </h1>

            <p className="text-sm sm:text-base max-w-2xl leading-relaxed" style={{ color: 'var(--muted)' }}>
              {zh
                ? '融合确定性统计引擎、在线重训随机森林 + 类 SHAP 特征归因、多模型 AI 工具链 Agent 与双人 RBAC 审批治理。每一个数字均可溯源，彻底杜绝大模型幻觉。'
                : 'Unifies deterministic z-test & Wilson statistics, online scikit-learn Random Forest + TreeSHAP attribution, a multi-LLM tool-calling agent, and RBAC experiment governance.'}
            </p>

            {/* Live Benchmark Telemetry Pills */}
            <div className="flex flex-wrap gap-2.5 pt-1">
              <div className="glass-card hover-lift-tile rounded-xl px-3.5 py-2 flex items-center gap-2 text-xs cursor-default">
                <Activity className="w-4 h-4 text-cyan-400" />
                <span className="font-num font-bold">49,162</span>
                <span style={{ color: 'var(--muted)' }}>{zh ? '可用预订尝试（英航样本）' : 'Usable attempts (BA sample)'}</span>
              </div>
              <div className="glass-card hover-lift-tile rounded-xl px-3.5 py-2 flex items-center gap-2 text-xs cursor-default">
                <Cpu className="w-4 h-4 text-violet-400" />
                <span className="font-num font-bold">0.7889</span>
                <span style={{ color: 'var(--muted)' }}>Hold-out ROC-AUC</span>
              </div>
              <div className="glass-card hover-lift-tile rounded-xl px-3.5 py-2 flex items-center gap-2 text-xs cursor-default">
                <TrendingUp className="w-4 h-4 text-emerald-400" />
                <span className="font-num font-bold">$118.5K/mo</span>
                <span style={{ color: 'var(--muted)' }}>{zh ? '估算 GBV（假设每单 $420）' : 'Est. GBV (assumes $420/booking)'}</span>
              </div>
            </div>
          </motion.div>

          {/* 3 Interactive Glowing Role Cards */}
          <div className="space-y-2.5">
            <div className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--muted)' }}>
              {zh ? '一键进入 SkyPath OTA 实时工作空间（免密体验三类企业角色）' : '1-Click Instant Role Access · SkyPath Airlines & OTA Workspace'}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              {roleCards.map((rc, idx) => (
                <SpotlightCard key={rc.role} interactive delay={0.1 + idx * 0.08} className="p-0">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleQuickDemo(rc.role)}
                    className="group w-full h-full p-4 text-left flex flex-col justify-between cursor-pointer"
                  >
                    <div>
                      <div className="h-1 w-10 rounded-full mb-3" style={{ background: rc.accentGrad }} />
                      <span
                        className="inline-block rounded-md px-2 py-0.5 text-[10px] font-num font-bold tracking-wider text-white"
                        style={{ background: rc.accentGrad, boxShadow: `0 4px 12px ${rc.glowColor}` }}
                      >
                        {rc.badge}
                      </span>
                      <div className="font-display font-bold text-base mt-2.5">{rc.title}</div>
                      <p className="text-xs mt-1 leading-relaxed" style={{ color: 'var(--muted)' }}>
                        {rc.desc}
                      </p>
                    </div>
                    <div className="mt-4 inline-flex items-center gap-1.5 text-xs font-bold" style={{ color: 'var(--accent)' }}>
                      <span>{rc.cta}</span>
                      <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-1" />
                    </div>
                  </button>
                </SpotlightCard>
              ))}
            </div>
          </div>
        </div>

        {/* Right Glassmorphic Sign-In / Register Card */}
        <SpotlightCard delay={0.18} className="lg:col-span-5 p-6 sm:p-7">
          <div
            className="relative grid grid-cols-2 p-1 rounded-xl mb-6 border"
            style={{ backgroundColor: 'var(--surface-2)', borderColor: 'var(--line)' }}
          >
            {(['login', 'register'] as const).map((m) => {
              const active = mode === m;
              return (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMode(m)}
                  className="relative z-10 py-2 text-xs font-bold rounded-lg cursor-pointer transition-colors"
                  style={{ color: active ? '#ffffff' : 'var(--muted)' }}
                >
                  {active && (
                    <motion.div
                      layoutId="authModePill"
                      transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                      className="absolute inset-0 rounded-lg -z-10"
                      style={{
                        background: 'linear-gradient(135deg, #4f46e5 0%, #7c3aed 100%)',
                        boxShadow: '0 4px 14px rgba(79, 70, 229, 0.4)',
                      }}
                    />
                  )}
                  {m === 'login'
                    ? zh
                      ? '账号密码登录'
                      : 'Workspace Sign In'
                    : zh
                    ? '创建新旅行社空间'
                    : 'Create OTA Workspace'}
                </button>
              );
            })}
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'register' && (
              <>
                <label className="block text-xs space-y-1.5">
                  <span className="font-medium" style={{ color: 'var(--muted)' }}>
                    {zh ? '旅行社 / 团队名称' : 'Agency / OTA Workspace Name'}
                  </span>
                  <input
                    required
                    type="text"
                    value={workspaceName}
                    onChange={(e) => setWorkspaceName(e.target.value)}
                    className="w-full rounded-xl border px-3.5 py-2.5 text-sm"
                    style={{ borderColor: 'var(--line)', backgroundColor: 'var(--surface-2)' }}
                  />
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <label className="block text-xs space-y-1.5">
                    <span className="font-medium" style={{ color: 'var(--muted)' }}>{zh ? '姓名' : 'Your Name'}</span>
                    <input
                      required
                      type="text"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      className="w-full rounded-xl border px-3.5 py-2.5 text-sm"
                      style={{ borderColor: 'var(--line)', backgroundColor: 'var(--surface-2)' }}
                    />
                  </label>
                  <label className="block text-xs space-y-1.5">
                    <span className="font-medium" style={{ color: 'var(--muted)' }}>{zh ? '职务' : 'Role Title'}</span>
                    <input
                      type="text"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      className="w-full rounded-xl border px-3.5 py-2.5 text-sm"
                      style={{ borderColor: 'var(--line)', backgroundColor: 'var(--surface-2)' }}
                    />
                  </label>
                </div>
              </>
            )}

            <label className="block text-xs space-y-1.5">
              <span className="font-medium" style={{ color: 'var(--muted)' }}>{zh ? '企业工作邮箱' : 'Work Email'}</span>
              <input
                required
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-xl border px-3.5 py-2.5 text-sm"
                style={{ borderColor: 'var(--line)', backgroundColor: 'var(--surface-2)' }}
              />
            </label>

            <label className="block text-xs space-y-1.5">
              <span className="font-medium" style={{ color: 'var(--muted)' }}>{zh ? '访问密码' : 'Password'}</span>
              <input
                required
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-xl border px-3.5 py-2.5 text-sm"
                style={{ borderColor: 'var(--line)', backgroundColor: 'var(--surface-2)' }}
              />
            </label>

            {err && (
              <div className="rounded-xl p-3 text-xs font-medium" style={{ backgroundColor: 'var(--bad-soft)', color: 'var(--bad)' }}>
                {err}
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="btn-aurora w-full rounded-xl py-3 text-sm font-bold flex items-center justify-center gap-2 cursor-pointer"
            >
              <Lock className="w-4 h-4" />
              {busy
                ? zh
                  ? '正在验证身份…'
                  : 'Authenticating…'
                : mode === 'login'
                ? zh
                  ? '进入智能转化工作台'
                  : 'Sign In to FlightPulse'
                : zh
                ? '初始化空间并进入'
                : 'Launch New Workspace'}
            </button>
          </form>

          <div className="mt-5 pt-4 border-t flex items-center justify-between text-[11px]" style={{ borderColor: 'var(--line)', color: 'var(--muted)' }}>
            <span className="flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
              {zh ? '默认演示密码：demo1234' : 'Demo password: demo1234'}
            </span>
            <span className="flex items-center gap-1 font-num">
              <CheckCircle2 className="w-3.5 h-3.5 text-indigo-400" /> JWT + RBAC
            </span>
          </div>
        </SpotlightCard>
      </div>

      <div className="max-w-6xl w-full mx-auto text-center text-xs" style={{ color: 'var(--muted)' }}>
        FlightPulse AI · Aviation Funnel Diagnostics, Causal De-Confounding & Controlled Experimentation
      </div>
    </div>
  );
};
