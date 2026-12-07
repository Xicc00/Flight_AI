import React, { useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import { CheckCircle2 } from 'lucide-react';
import { CsvUploadModal } from './components/CsvUploadModal';
import { Layout } from './components/Layout';
import { PageHeader } from './components/PageHeader';
import { AppProvider, useApp } from './context/AppContext';
import { CampaignsPage } from './pages/CampaignsPage';
import { CopilotPage } from './pages/CopilotPage';
import { DataHubPage } from './pages/DataHubPage';
import { ExperimentLabPage } from './pages/ExperimentLabPage';
import { ExplainPage } from './pages/ExplainPage';
import { LoginPage } from './pages/LoginPage';
import { ModelStudioPage } from './pages/ModelStudioPage';
import { PilotMetricsPage } from './pages/PilotMetricsPage';
import { SegmentExplorerPage } from './pages/SegmentExplorerPage';
import { SettingsPage } from './pages/SettingsPage';
import { TodayPage } from './pages/TodayPage';
import { WeeklyBriefPage } from './pages/WeeklyBriefPage';

const AppShell: React.FC = () => {
  const { loadingAuth, user, activeTab, setActiveTab, toastMsg, lang } = useApp();
  const [jumpPatternKey, setJumpPatternKey] = useState<string | null>(null);

  if (loadingAuth) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3 text-sm" style={{ color: 'var(--muted)' }}>
        <div className="w-9 h-9 rounded-full border-2 border-indigo-500 border-t-transparent animate-spin" />
        <span className="font-display font-semibold">Initializing FlightPulse AI…</span>
      </div>
    );
  }

  if (!user) {
    return <LoginPage />;
  }

  const zh = lang === 'zh';
  const SECONDARY: Partial<Record<string, { eyebrow: string; title: string; subtitle: string }>> = {
    check: {
      eyebrow: zh ? '步骤 5 · 数据' : 'Step 5 · Data',
      title: zh ? '数据体检' : 'Data check',
      subtitle: zh ? '打分之前先检查导出数据：必需字段、结果、取值范围、重复和小样本分组。别的格式可以手动对应字段。' : 'Before anything is scored, the export is checked: required fields, outcomes, value ranges, duplicates and small groups. Other formats can be mapped.',
    },
    week: {
      eyebrow: zh ? '结账洞察' : 'Checkout insights',
      title: zh ? '每周结账简报' : 'Weekly checkout brief',
      subtitle: zh ? '哪一类旅客的出票率明显更低？AI 起草一个结账页 A/B 实验，经理批准后执行。' : 'Which traveler group books clearly less often? The AI drafts one checkout A/B test for a manager to approve.',
    },
    compare: {
      eyebrow: zh ? '结账洞察' : 'Checkout insights',
      title: zh ? '客群对比' : 'Segment explorer',
      subtitle: zh ? '按渠道、行程、加购、提前天数、国家等对比出票率，带 95% 区间和显著性检验。' : 'Compare booking rates by channel, trip, add-ons, lead time, market and more — with 95% ranges and significance tests.',
    },
    lab: {
      eyebrow: zh ? '结账洞察' : 'Checkout insights',
      title: zh ? '结账 A/B 实验' : 'Checkout A/B tests',
      subtitle: zh ? '实验从提交、审批、执行到记录结果的全过程，自动检查分组比例并判断胜负。' : 'Every checkout test from submission and approval to results, with automatic sample-ratio checks and a verdict.',
    },
    copilot: {
      eyebrow: zh ? '结账洞察' : 'Checkout insights',
      title: zh ? 'AI 数据助手' : 'AI analyst',
      subtitle: zh ? '用中文或英文提问，比如"#38759 为什么可能会买"或"哪些预订值得跟进"。数字都来自工具。' : 'Ask in plain language — for example "why is #38759 likely to book?" or "which bookings are worth a follow-up?". Every number comes from a tool.',
    },
    settings: {
      eyebrow: zh ? '经营' : 'Business',
      title: zh ? '工作空间与 AI' : 'Workspace & AI',
      subtitle: zh ? '客单价、毛利、最小样本量、团队成员，以及使用哪个大模型。' : 'Booking value, margin, minimum group size, team members, and which language model the agents use.',
    },
  };
  const sec = SECONDARY[activeTab];

  const handlePickPatternFromExplorer = (patternKey: string) => {
    setJumpPatternKey(patternKey);
    setActiveTab('week');
  };

  return (
    <>
      <Layout>
        <AnimatePresence mode="wait">
          <motion.div
            key={activeTab}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
          >
            {sec && (
              <div className="mb-6">
                <PageHeader eyebrow={sec.eyebrow} title={sec.title} subtitle={sec.subtitle} />
              </div>
            )}
            {activeTab === 'today' && <TodayPage />}
            {activeTab === 'explain' && <ExplainPage />}
            {activeTab === 'campaigns' && <CampaignsPage />}
            {activeTab === 'week' && (
              <WeeklyBriefPage
                initialPatternKey={jumpPatternKey}
                onClearInitialPattern={() => setJumpPatternKey(null)}
              />
            )}
            {activeTab === 'check' && <DataHubPage />}
            {activeTab === 'compare' && (
              <SegmentExplorerPage onPickPatternForBrief={handlePickPatternFromExplorer} />
            )}
            {activeTab === 'model' && <ModelStudioPage />}
            {activeTab === 'lab' && <ExperimentLabPage />}
            {activeTab === 'copilot' && <CopilotPage />}
            {activeTab === 'pilot' && <PilotMetricsPage />}
            {activeTab === 'settings' && <SettingsPage />}
          </motion.div>
        </AnimatePresence>
      </Layout>

      <CsvUploadModal />

      <AnimatePresence>
        {toastMsg && (
          <motion.div
            initial={{ opacity: 0, y: 24, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.95 }}
            role="status"
            aria-live="polite"
            className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 rounded-2xl border px-4 py-2.5 text-xs sm:text-sm font-semibold shadow-2xl backdrop-blur-xl"
            style={{
              backgroundColor: 'var(--surface-solid)',
              borderColor: 'var(--line-strong)',
              color: 'var(--ink)',
            }}
          >
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{toastMsg}</span>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
};

export function App() {
  return (
    <MotionConfig reducedMotion="user">
      <AppProvider>
        <AppShell />
      </AppProvider>
    </MotionConfig>
  );
}

export default App;
