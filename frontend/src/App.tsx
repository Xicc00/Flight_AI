import React, { useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import { CheckCircle2 } from 'lucide-react';
import { CsvUploadModal } from './components/CsvUploadModal';
import { Layout } from './components/Layout';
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
  const { loadingAuth, user, activeTab, setActiveTab, toastMsg } = useApp();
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
