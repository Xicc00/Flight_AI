import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowRight, Globe, Lock, Moon, Plane, Sparkles, Sun } from 'lucide-react';
import { apiFetch } from '../api/client';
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
      initials: 'AC',
      grad: 'linear-gradient(135deg, #4f7bff, #3456f3)',
      title: zh ? '增长经理' : 'Growth manager',
      who: 'Alex Chen',
      can: zh ? '看挽回名单和原因，准备活动' : 'Works the win-back list and prepares campaigns',
    },
    {
      role: 'approver' as const,
      initials: 'SJ',
      grad: 'linear-gradient(135deg, #9b5cff, #6a4bff)',
      title: zh ? '电商负责人' : 'E-commerce lead',
      who: 'Sarah Jenkins',
      can: zh ? '批准活动和实验，记录结果' : 'Approves campaigns and tests, records results',
    },
    {
      role: 'admin' as const,
      initials: 'YJ',
      grad: 'linear-gradient(135deg, #16c6b8, #0e9e93)',
      title: zh ? '平台管理员' : 'Platform admin',
      who: 'Yuanhao Jiang',
      can: zh ? '训练模型，设置成本和 AI' : 'Trains the model, sets costs and AI',
    },
  ];

  const inputCls = 'w-full rounded-xl border px-3.5 py-2.5 text-sm';
  const inputStyle = { borderColor: 'var(--line)', backgroundColor: 'var(--surface-solid)' };

  const preview = [
    { route: 'ICNPEN', market: 'Malaysia', chance: 0.79, action: zh ? '客服电话' : 'Agent call', color: '#c9b8ff', reasons: [zh ? '航线 +24' : 'Route +24', zh ? '来自 Malaysia +19' : 'Malaysia +19'] },
    { route: 'PENTPE', market: 'Malaysia', chance: 0.39, action: zh ? '锁价 24 小时' : 'Price lock', color: '#ffd38a', reasons: [zh ? '加购行李 +3' : 'Baggage +3', zh ? '选座 +6' : 'Seat +6'] },
    { route: 'MELSGN', market: 'Australia', chance: 0.11, action: zh ? '自动提醒' : 'Reminder', color: '#8ff0e6', reasons: [zh ? '手机 −4' : 'Mobile −4', zh ? '停留 31 天 −2' : '31-day stay −2'] },
  ];

  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-2">
      {/* Left: what it does, with a small live-looking preview */}
      <section
        className="relative overflow-hidden px-6 sm:px-12 py-10 flex flex-col text-white"
        style={{ background: 'linear-gradient(150deg, #3d2ff0 0%, #3456f3 45%, #0aa6c9 100%)' }}
      >
        <div className="absolute -right-24 -top-24 w-96 h-96 rounded-full" style={{ background: 'radial-gradient(closest-side, rgba(255,255,255,0.18), transparent)' }} />
        <div className="absolute -left-20 bottom-0 w-80 h-80 rounded-full" style={{ background: 'radial-gradient(closest-side, rgba(6,214,240,0.35), transparent)' }} />
        <div className="relative flex items-center gap-2.5">
          <span className="w-10 h-10 rounded-xl flex items-center justify-center" style={{ backgroundColor: 'rgba(255,255,255,0.16)', boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.25)' }}>
            <Plane className="w-5 h-5" />
          </span>
          <span className="font-display font-bold text-xl tracking-[-0.03em]">FlightPulse</span>
          <span className="text-[10.5px] font-bold rounded-full px-2 py-0.5" style={{ backgroundColor: 'rgba(255,255,255,0.22)' }}>
            AI
          </span>
        </div>

        <div className="relative mt-12 lg:mt-20 max-w-xl space-y-5">
          <h1 className="font-display text-[38px] sm:text-[48px] font-bold leading-[1.05] tracking-[-0.04em]">
            {zh ? (
              <>
                追回快要流失的
                <br />
                机票订单。
              </>
            ) : (
              'Win back the flight bookings you are about to lose.'
            )}
          </h1>
          <p className="text-[15.5px] leading-relaxed" style={{ color: 'rgba(255,255,255,0.86)' }}>
            {zh
              ? 'FlightPulse 预测每一次没完成的预订还会不会买，说明原因，算出最划算的跟进方式，并用对照组证明效果。数字由代码计算，AI 写简报和文案。'
              : 'FlightPulse predicts whether each unfinished booking would still buy, explains why, picks the follow-up that pays most, and proves the result with a hold-out group. Code computes the numbers; AI writes the briefing and messages.'}
          </p>
        </div>

        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, delay: 0.15 }}
          className="relative mt-10 max-w-xl rounded-2xl p-3 space-y-2"
          style={{ backgroundColor: 'rgba(255,255,255,0.1)', boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.2)', backdropFilter: 'blur(8px)' }}
        >
          <div className="flex justify-between px-2 pt-1 text-[11.5px]" style={{ color: 'rgba(255,255,255,0.75)' }}>
            <span>{zh ? '今日挽回名单' : "Today's win-back list"}</span>
            <span>{zh ? '购买概率 · 跟进方式' : 'Booking chance · follow-up'}</span>
          </div>
          {preview.map((r, i) => (
            <motion.div
              key={r.route}
              initial={{ opacity: 0, x: -12 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.5, delay: 0.3 + i * 0.12 }}
              className="rounded-xl px-3 py-2.5 flex items-center gap-3"
              style={{ backgroundColor: i === 0 ? 'rgba(255,255,255,0.96)' : 'rgba(255,255,255,0.14)', color: i === 0 ? '#0d1426' : '#fff' }}
            >
              <span className="font-display font-bold text-lg w-12 font-num">{Math.round(r.chance * 100)}%</span>
              <span className="flex-1 min-w-0">
                <span className="block text-[13px] font-semibold truncate">
                  {r.route} · {r.market}
                </span>
                <span className="block text-[11px] truncate" style={{ opacity: 0.75 }}>
                  {r.reasons.join(' · ')}
                </span>
              </span>
              <span
                className="text-[11.5px] font-semibold rounded-full px-2.5 py-0.5 whitespace-nowrap"
                style={{ backgroundColor: i === 0 ? '#ece7ff' : 'rgba(255,255,255,0.16)', color: i === 0 ? '#5a3df0' : r.color }}
              >
                {r.action}
              </span>
            </motion.div>
          ))}
        </motion.div>

        <div className="relative mt-auto pt-10 text-[11.5px]" style={{ color: 'rgba(255,255,255,0.65)' }}>
          {zh ? '演示数据：约 5 万条英航公开预订记录；SkyPath 是虚构的公司名。' : 'Demo data: about 50,000 public British Airways booking attempts; SkyPath is a made-up company.'}
        </div>
      </section>

      {/* Right: sign in and the demo roles */}
      <section className="relative px-5 sm:px-10 py-8 flex flex-col">
        <div className="flex justify-end gap-2">
          <button type="button" onClick={() => setLang(lang === 'en' ? 'zh' : 'en')} className="btn-ghost inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold cursor-pointer">
            <Globe className="w-3.5 h-3.5" />
            {lang === 'en' ? '中文' : 'English'}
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

        <div className="w-full max-w-[440px] mx-auto my-auto py-8 space-y-6">
          <div className="glass-card p-6 sm:p-7" style={{ boxShadow: 'var(--card-hover-shadow)' }}>
            <h2 className="font-display text-[26px] font-bold tracking-[-0.03em]">
              {mode === 'login' ? (zh ? '登录' : 'Sign in') : zh ? '为团队创建工作空间' : 'Create a workspace'}
            </h2>
            <div className="mt-3 mb-5 inline-flex gap-1 p-1 rounded-xl text-xs" style={{ backgroundColor: 'var(--surface-2)' }}>
              {(['login', 'register'] as const).map((m) => {
                const active = mode === m;
                return (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setMode(m)}
                    className="rounded-lg px-3 py-1.5 font-semibold cursor-pointer transition"
                    style={{ backgroundColor: active ? 'var(--surface-solid)' : 'transparent', color: active ? 'var(--ink)' : 'var(--muted)', boxShadow: active ? 'var(--card-shadow), 0 1px 4px rgba(13,20,38,0.08)' : 'none' }}
                  >
                    {m === 'login' ? (zh ? '已有账号' : 'Have an account') : zh ? '新建空间' : 'New workspace'}
                  </button>
                );
              })}
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === 'register' && (
                <>
                  <label className="block text-xs space-y-1.5">
                    <span className="font-semibold">{zh ? '旅行社 / 团队名称' : 'Agency or team name'}</span>
                    <input required type="text" value={workspaceName} onChange={(e) => setWorkspaceName(e.target.value)} className={inputCls} style={inputStyle} />
                  </label>
                  <div className="grid grid-cols-2 gap-3">
                    <label className="block text-xs space-y-1.5">
                      <span className="font-semibold">{zh ? '姓名' : 'Your name'}</span>
                      <input required type="text" value={fullName} onChange={(e) => setFullName(e.target.value)} className={inputCls} style={inputStyle} />
                    </label>
                    <label className="block text-xs space-y-1.5">
                      <span className="font-semibold">{zh ? '职务' : 'Job title'}</span>
                      <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} className={inputCls} style={inputStyle} />
                    </label>
                  </div>
                </>
              )}
              <label className="block text-xs space-y-1.5">
                <span className="font-semibold">{zh ? '工作邮箱' : 'Work email'}</span>
                <input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} style={inputStyle} />
              </label>
              <label className="block text-xs space-y-1.5">
                <span className="font-semibold">{zh ? '密码' : 'Password'}</span>
                <input required type="password" value={password} onChange={(e) => setPassword(e.target.value)} className={inputCls} style={inputStyle} />
              </label>
              {err && (
                <div role="alert" className="rounded-xl p-3 text-xs font-medium" style={{ backgroundColor: 'var(--bad-soft)', color: 'var(--bad)' }}>
                  {err}
                </div>
              )}
              <button type="submit" disabled={busy} className="btn-primary w-full rounded-xl py-3 text-sm font-semibold cursor-pointer disabled:opacity-60">
                {busy ? (zh ? '正在登录…' : 'Signing in…') : mode === 'login' ? (zh ? '登录' : 'Sign in') : zh ? '创建并登录' : 'Create and sign in'}
              </button>
            </form>
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center gap-1.5 text-[12.5px]" style={{ color: 'var(--muted)' }}>
              <Sparkles className="w-3.5 h-3.5" style={{ color: 'var(--cyan)' }} />
              {zh ? '演示：点一个角色直接进入（密码 ' : 'Demo — one click to sign in as a role (password '}
              <code className="rounded px-1.5 py-0.5 text-[11.5px]" style={{ backgroundColor: 'var(--surface-2)' }}>
                demo1234
              </code>
              {zh ? '）' : ')'}
            </div>
            {roles.map((r, i) => (
              <motion.button
                key={r.role}
                type="button"
                disabled={busy}
                onClick={() => handleQuickDemo(r.role)}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.4, delay: 0.1 + i * 0.06 }}
                className="glass-card group w-full flex items-center gap-3.5 px-4 py-3 text-left cursor-pointer disabled:opacity-60 hover:translate-x-1"
                style={{ borderRadius: 16 }}
              >
                <span className="w-10 h-10 rounded-full flex items-center justify-center text-xs font-bold text-white shrink-0" style={{ background: r.grad, boxShadow: '0 0 0 3px var(--surface-solid), 0 4px 10px -4px rgba(13,20,38,0.4)' }}>
                  {r.initials}
                </span>
                <span className="flex-1 min-w-0">
                  <span className="block text-[14.5px] font-semibold">{r.title}</span>
                  <span className="block text-xs truncate" style={{ color: 'var(--muted)' }}>
                    {r.who} · {r.can}
                  </span>
                </span>
                <ArrowRight className="w-4 h-4 shrink-0 transition-transform group-hover:translate-x-1" style={{ color: 'var(--muted)' }} />
              </motion.button>
            ))}
            <p className="flex items-start gap-1.5 text-[11.5px] pt-1" style={{ color: 'var(--muted)' }}>
              <Lock className="w-3.5 h-3.5 mt-0.5 shrink-0" />
              {zh
                ? 'AI 密钥只保存在服务器上。公开演示每晚自动恢复，上传的文件 2 小时后删除，请不要上传真实客户数据。'
                : 'API keys stay on the server. The public demo is restored every night and uploads are deleted after 2 hours — do not upload real customer data.'}
            </p>
          </div>
        </div>
      </section>
    </div>
  );
};
