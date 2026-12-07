import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowRight, Globe, Moon, Plane, Sun } from 'lucide-react';
import { apiFetch } from '../api/client';
import { SpotlightCard } from '../components/MotionPrimitives';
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

  const roles = [
    {
      role: 'analyst' as const,
      title: zh ? '增长产品经理' : 'Growth manager',
      who: 'Alex Chen',
      can: zh ? '找缺口、起草实验方案' : 'Finds gaps and drafts tests',
    },
    {
      role: 'approver' as const,
      title: zh ? '电商负责人' : 'E-commerce lead',
      who: 'Sarah Jenkins',
      can: zh ? '审批实验，查看进行中的测试' : 'Approves tests and watches running ones',
    },
    {
      role: 'admin' as const,
      title: zh ? '平台管理员' : 'Platform admin',
      who: 'Yuanhao Jiang',
      can: zh ? '重新训练模型，管理 AI 密钥与设置' : 'Retrains the model, manages AI keys and settings',
    },
  ];

  const inputCls = 'w-full rounded-lg border px-3.5 py-2.5 text-sm';
  const inputStyle = { borderColor: 'var(--line)', backgroundColor: 'var(--surface)' };

  return (
    <div className="relative min-h-screen flex flex-col p-4 sm:p-8">
      {/* Top bar */}
      <div className="max-w-6xl w-full mx-auto flex justify-between items-center">
        <div className="flex items-center gap-3">
          <div className="brand-mark w-10 h-10 rounded-xl flex items-center justify-center">
            <Plane className="w-5 h-5" />
          </div>
          <span className="font-display font-bold text-lg">FlightPulse <span className="brand-ai">AI</span></span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setLang(lang === 'en' ? 'zh' : 'en')}
            className="glass-card inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer"
          >
            <Globe className="w-3.5 h-3.5" />
            {lang === 'en' ? '中文' : 'English'}
          </button>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={zh ? '切换浅色 / 深色' : 'Switch light / dark'}
            title={zh ? '切换浅色 / 深色' : 'Switch light / dark'}
            className="glass-card rounded-lg p-2 cursor-pointer"
          >
            {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
          </button>
        </div>
      </div>

      <div className="max-w-6xl w-full mx-auto mt-10 lg:mt-16 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
        {/* Left: what it does, then the demo roles as a departures board */}
        <div className="lg:col-span-7 space-y-7">
          <div className="space-y-4">
            <p className="text-sm font-medium" style={{ color: 'var(--muted)' }}>
              {zh ? '面向航司与在线旅行社的电商团队' : 'For airline and online travel agency e-commerce teams'}
            </p>
            <h1 className={`font-display text-[34px] sm:text-[44px] font-bold leading-[1.15] ${zh ? '' : 'max-w-[18ch]'}`}>
              {zh ? (
                <>
                  <span className="block">找出还能追回的机票订单，</span>
                  <span className="block">知道为什么，也知道怎么追。</span>
                </>
              ) : (
                'Win back the flight bookings you are about to lose.'
              )}
            </h1>
            <p className="text-[15px] sm:text-base max-w-[60ch] leading-relaxed" style={{ color: 'var(--muted)' }}>
              {zh
                ? 'FlightPulse 用机器学习预测每一次没完成的预订还会不会买，解释原因，并算出最划算的跟进方式：客服电话、锁价还是提醒。随机对照组证明跟进到底多带来了多少订单。数字都由代码计算，AI 负责写简报和文案。'
                : 'FlightPulse predicts whether each unfinished booking would still buy, explains why, and picks the follow-up that pays most: an agent call, a price lock or a reminder. A random hold-out group proves how many bookings the follow-up really added. Code computes every number; AI writes the briefing and messages.'}
            </p>
          </div>

          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35 }}
            className="rounded-2xl overflow-hidden"
            style={{ backgroundColor: 'var(--board)', color: 'var(--board-ink)' }}
          >
            <div className="px-5 py-3 flex items-center justify-between text-xs" style={{ color: 'var(--board-muted)' }}>
              <span>{zh ? '体验演示：选一个角色直接进入，无需密码' : 'Try the demo: pick a role, no password needed'}</span>
              <span className="hidden sm:inline">SkyPath Airlines & OTA</span>
            </div>
            <ul>
              {roles.map((r) => (
                <li key={r.role} className="border-t" style={{ borderColor: 'var(--board-line)' }}>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleQuickDemo(r.role)}
                    className="group w-full px-5 py-4 grid grid-cols-[1fr_auto] sm:grid-cols-[190px_1fr_auto] items-center gap-x-5 gap-y-0.5 text-left cursor-pointer transition-colors hover:bg-[var(--board-hover)] disabled:opacity-60"
                  >
                    <span className="text-lg font-semibold" style={{ color: 'var(--signal)' }}>
                      {r.title}
                    </span>
                    <span className="hidden sm:block min-w-0">
                      <span className="block text-sm truncate">{r.can}</span>
                      <span className="block text-xs truncate" style={{ color: 'var(--board-muted)' }}>{r.who}</span>
                    </span>
                    <span className="row-span-2 sm:row-span-1 inline-flex items-center gap-1.5 text-sm font-semibold">
                      {zh ? '进入' : 'Enter'}
                      <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-1" />
                    </span>
                    <span className="sm:hidden text-xs" style={{ color: 'var(--board-muted)' }}>
                      {r.who} · {r.can}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </motion.div>

          <p className="text-xs" style={{ color: 'var(--muted)' }}>
            {zh
              ? '演示空间已载入约 5 万条英国航空预订记录样本；SkyPath 是虚构的公司名。'
              : 'The demo workspace holds a sample of about 50,000 British Airways booking attempts. SkyPath is a made-up company.'}{' '}
            {zh
              ? '公开演示每晚自动恢复，上传的文件 2 小时后删除，请不要上传真实客户数据。'
              : 'The public demo is restored every night and uploads are deleted after 2 hours — please do not upload real customer data.'}
          </p>
        </div>

        {/* Right: account sign-in, the secondary way in */}
        <SpotlightCard delay={0.1} className="lg:col-span-5 p-6 sm:p-7">
          <h2 className="font-display text-xl font-bold">
            {mode === 'login' ? (zh ? '用账号登录' : 'Sign in with your account') : zh ? '为团队创建工作空间' : 'Create a workspace for your team'}
          </h2>
          <div className="mt-4 mb-5 flex gap-5 border-b text-sm" style={{ borderColor: 'var(--line)' }}>
            {(['login', 'register'] as const).map((m) => {
              const active = mode === m;
              return (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMode(m)}
                  className="-mb-px pb-2.5 border-b-2 font-semibold cursor-pointer transition-colors"
                  style={{ borderColor: active ? 'var(--signal)' : 'transparent', color: active ? 'var(--ink)' : 'var(--muted)' }}
                >
                  {m === 'login' ? (zh ? '登录' : 'Sign in') : zh ? '新建空间' : 'New workspace'}
                </button>
              );
            })}
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'register' && (
              <>
                <label className="block text-xs space-y-1.5">
                  <span className="font-medium" style={{ color: 'var(--muted)' }}>
                    {zh ? '旅行社 / 团队名称' : 'Agency or team name'}
                  </span>
                  <input required type="text" value={workspaceName} onChange={(e) => setWorkspaceName(e.target.value)} className={inputCls} style={inputStyle} />
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <label className="block text-xs space-y-1.5">
                    <span className="font-medium" style={{ color: 'var(--muted)' }}>{zh ? '姓名' : 'Your name'}</span>
                    <input required type="text" value={fullName} onChange={(e) => setFullName(e.target.value)} className={inputCls} style={inputStyle} />
                  </label>
                  <label className="block text-xs space-y-1.5">
                    <span className="font-medium" style={{ color: 'var(--muted)' }}>{zh ? '职务' : 'Job title'}</span>
                    <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} className={inputCls} style={inputStyle} />
                  </label>
                </div>
              </>
            )}

            <label className="block text-xs space-y-1.5">
              <span className="font-medium" style={{ color: 'var(--muted)' }}>{zh ? '工作邮箱' : 'Work email'}</span>
              <input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} style={inputStyle} />
            </label>

            <label className="block text-xs space-y-1.5">
              <span className="font-medium" style={{ color: 'var(--muted)' }}>{zh ? '密码' : 'Password'}</span>
              <input required type="password" value={password} onChange={(e) => setPassword(e.target.value)} className={inputCls} style={inputStyle} />
            </label>

            {err && (
              <div role="alert" className="rounded-lg p-3 text-xs font-medium" style={{ backgroundColor: 'var(--bad-soft)', color: 'var(--bad)' }}>
                {err}
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="btn-aurora w-full rounded-lg py-3 text-sm font-semibold cursor-pointer disabled:opacity-60"
            >
              {busy
                ? zh
                  ? '正在登录…'
                  : 'Signing in…'
                : mode === 'login'
                ? zh
                  ? '登录'
                  : 'Sign in'
                : zh
                ? '创建并登录'
                : 'Create and sign in'}
            </button>
          </form>

          <p className="mt-5 pt-4 border-t text-xs" style={{ borderColor: 'var(--line)', color: 'var(--muted)' }}>
            {zh ? '演示账号的密码是 demo1234。' : 'The demo accounts use the password demo1234.'}
          </p>
        </SpotlightCard>
      </div>
    </div>
  );
};
