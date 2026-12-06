import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { Bot, Send, Sparkles, Wrench } from 'lucide-react';
import { apiFetch } from '../api/client';
import { SpotlightCard } from '../components/MotionPrimitives';
import { useApp } from '../context/AppContext';

interface ChatMsg {
  role: 'user' | 'assistant';
  content: string;
  toolsUsed?: string[];
  trace?: string[];
  mode?: string;
}

const PRESETS_EN = [
  'How do mobile travelers who add extra baggage compare with web travelers?',
  'Which booking markets have the lowest completion rate?',
  'How many weeks would a test on all mobile attempts need at a 15% lift?',
  'Why does the model score long flights lower?',
];

const PRESETS_ZH = [
  '勾选了额外托运行李的移动端旅客与网页端旅客相比完单率差多少？',
  '哪些预订客源市场的完单率最低？',
  '如果针对全体移动端用户检测 15% 的相对提升，需要多少样本量和运行几周？',
  '为什么随机森林模型对超过 8 小时的长航程航班打分较低？',
];

export const CopilotPage: React.FC = () => {
  const { workspace, lang, showToast } = useApp();
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [input, setInput] = useState<string>('');
  const [busy, setBusy] = useState<boolean>(false);

  const zh = lang === 'zh';
  const chips = zh ? PRESETS_ZH : PRESETS_EN;

  const sendQuestion = async (qText: string) => {
    const q = qText.trim();
    if (!q || busy) return;
    setBusy(true);
    setInput('');
    const nextHistory = [...messages, { role: 'user' as const, content: q }];
    setMessages(nextHistory);

    try {
      const res = await apiFetch('/api/agent/chat', {
        method: 'POST',
        body: JSON.stringify({
          question: q,
          history: messages.map((m) => ({ role: m.role, content: m.content })),
          language: lang,
        }),
      });
      setMessages([
        ...nextHistory,
        {
          role: 'assistant',
          content: res.answer,
          toolsUsed: res.tools_used || [],
          trace: res.trace || [],
          mode: res.mode,
        },
      ]);
    } catch (e: any) {
      showToast(e.message || 'Analyst agent error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <SpotlightCard className="p-6 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b pb-4" style={{ borderColor: 'var(--line)' }}>
        <div className="flex items-center gap-3">
          <div
            className="w-10 h-10 rounded-xl flex items-center justify-center text-white shadow-lg"
            style={{ background: 'linear-gradient(135deg, #f59e0b, #ec4899, #8b5cf6)' }}
          >
            <Bot className="w-5 h-5" />
          </div>
          <div>
            <span className="text-xs font-bold uppercase tracking-wider text-gradient-brand">
              {zh ? '受控工具链问答 · 零幻觉保障' : 'Grounded Tool-Calling Conversational Analyst'}
            </span>
            <h2 className="font-display text-xl font-extrabold">
              {zh ? '向 AI 数据分析助手提问 (Ask the Analyst Copilot)' : 'Ask the Analyst Copilot'}
            </h2>
          </div>
        </div>

        <span
          className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold"
          style={{
            backgroundColor: workspace?.llm.live_llm_ready ? 'var(--good-soft)' : 'var(--info-soft)',
            color: workspace?.llm.live_llm_ready ? 'var(--good)' : 'var(--info)',
          }}
        >
          <span className="h-2 w-2 rounded-full bg-current animate-pulse" />
          {workspace?.llm.live_llm_ready
            ? `Live LLM: ${workspace.llm.effective_provider} (${workspace.llm.effective_model})`
            : zh
            ? '未配置大模型 key：回答由内置规则生成（未使用 AI）'
            : 'No LLM key: answers come from built-in rules (no AI used)'}
        </span>
      </div>

      {/* Preset Question Chips */}
      <div className="flex flex-wrap gap-2">
        {chips.map((c) => (
          <motion.button
            whileHover={{ scale: 1.03, y: -2.5 }}
            whileTap={{ scale: 0.97 }}
            key={c}
            type="button"
            disabled={busy}
            onClick={() => sendQuestion(c)}
            className="hover-lift-tile rounded-xl border px-3.5 py-2 text-xs font-medium text-left cursor-pointer"
            style={{ borderColor: 'var(--line)', backgroundColor: 'var(--surface-2)' }}
          >
            ✦ {c}
          </motion.button>
        ))}
      </div>

      {/* Conversation Area */}
      <div
        className="min-h-[340px] max-h-[520px] overflow-y-auto rounded-2xl border p-5 space-y-4"
        style={{ borderColor: 'var(--line)', backgroundColor: 'var(--surface-2)' }}
      >
        {messages.length === 0 && (
          <div className="py-16 text-center text-xs space-y-3" style={{ color: 'var(--muted)' }}>
            <div
              className="w-14 h-14 rounded-2xl mx-auto flex items-center justify-center text-white shadow-xl"
              style={{ background: 'linear-gradient(135deg, #4f46e5, #8b5cf6, #06b6d4)' }}
            >
              <Sparkles className="w-7 h-7" />
            </div>
            <div className="font-display font-bold text-sm" style={{ color: 'var(--ink)' }}>
              {zh ? '实时统计与归因工具已挂载' : 'Deterministic Statistical & SHAP Tools Ready'}
            </div>
            <div className="max-w-md mx-auto">
              {zh
                ? '点击上方任意预设问题，或在下方输入您想核查的客群、市场、模型归因或实验样本量问题。'
                : 'Click any preset question chip above or type a custom analytical question below.'}
            </div>
          </div>
        )}

        {messages.map((m, idx) => (
          <motion.div
            key={idx}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}
          >
            <div
              className="max-w-2xl rounded-2xl px-4 py-3.5 text-xs sm:text-sm space-y-2 shadow-md"
              style={
                m.role === 'user'
                  ? {
                      background: 'linear-gradient(135deg, #4f46e5 0%, #7c3aed 100%)',
                      color: '#ffffff',
                    }
                  : { backgroundColor: 'var(--surface-solid)', border: '1px solid var(--line)' }
              }
            >
              {m.toolsUsed && m.toolsUsed.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-num">
                  <Wrench className="w-3.5 h-3.5 text-cyan-400" />
                  <span className="font-semibold text-cyan-400">Tools used:</span>
                  {m.toolsUsed.map((tl) => (
                    <span key={tl} className="rounded-md px-2 py-0.5" style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}>
                      {tl}
                    </span>
                  ))}
                </div>
              )}
              {m.role === 'assistant' && m.mode && m.mode !== 'live_llm' && (
                <div className="text-[11px] font-semibold" style={{ color: 'var(--warn)' }}>
                  {zh ? '规则模板回答（未使用 AI 大模型）' : 'Rule-based answer (no AI model used)'}
                </div>
              )}
              <div className="whitespace-pre-wrap leading-relaxed">{m.content}</div>
              {m.trace && m.trace.length > 0 && (
                <details className="text-[11px] font-num pt-1" style={{ color: 'var(--muted)' }}>
                  <summary className="cursor-pointer font-semibold">
                    {zh ? '展开工具调用明细' : 'View tool trace'}
                  </summary>
                  <pre className="mt-1.5 p-2.5 rounded-xl bg-[#0b1020] text-emerald-300 whitespace-pre-wrap">
                    {m.trace.join('\n')}
                  </pre>
                </details>
              )}
            </div>
          </motion.div>
        ))}

        {busy && (
          <div className="flex items-center gap-2 text-xs font-semibold text-indigo-400">
            <Sparkles className="w-4 h-4 animate-spin" />
            {zh ? '正在调用统计与归因工具计算…' : 'Querying statistical & model tools…'}
          </div>
        )}
      </div>

      {/* Input Form */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          sendQuestion(input);
        }}
        className="flex gap-2.5"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={
            zh
              ? '输入关于渠道、市场、行李附加服务或样本量的问题…'
              : 'Ask about channels, markets, add-ons, model drivers, or experiment duration…'
          }
          className="flex-1 rounded-xl border px-4 py-3 text-sm"
          style={{ borderColor: 'var(--line)', backgroundColor: 'var(--surface-solid)' }}
        />
        <button
          type="submit"
          disabled={busy || !input.trim()}
          className="btn-aurora inline-flex items-center gap-2 rounded-xl px-6 py-3 text-sm font-bold cursor-pointer disabled:opacity-45"
        >
          <Send className="w-4 h-4" />
          {zh ? '提问' : 'Ask'}
        </button>
      </form>
    </SpotlightCard>
  );
};
