import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  apiFetch,
  getStoredToken,
  getStoredWorkspaceId,
  setStoredToken,
  setStoredWorkspaceId,
} from '../api/client';
import { Lang, UI_TEXT } from '../i18n/translations';

export interface UserInfo {
  id: number;
  email: string;
  full_name: string;
  title: string;
  is_demo: boolean;
}

export interface WorkspaceSummary {
  id: number;
  slug: string;
  name: string;
  currency: string;
  role: 'analyst' | 'approver' | 'admin';
}

export interface WorkspaceDetail {
  id: number;
  slug: string;
  name: string;
  role: 'analyst' | 'approver' | 'admin';
  currency: string;
  avg_booking_value: number;
  gross_margin_pct: number;
  min_group_size: number;
  default_weeks: number;
  hours_per_report: number;
  staff_cost_per_hour: number;
  active_dataset_id: number | null;
  active_model_id: number | null;
  llm: {
    configured_provider: string;
    configured_model: string;
    configured_base_url: string;
    has_workspace_key: boolean;
    masked_workspace_key: string | null;
    effective_provider: string;
    effective_model: string;
    live_llm_ready: boolean;
  };
  team: Array<{
    user_id: number;
    full_name: string;
    email: string;
    title: string;
    role: string;
  }>;
}

export interface DatasetSnapshotItem {
  id: number;
  name: string;
  period_label: string;
  weeks_covered: number;
  min_n: number;
  total_rows: number;
  usable_rows: number;
  bookings: number;
  booking_rate: number;
  blocked: boolean;
  has_warnings: boolean;
  has_timestamp: boolean;
  has_user_id: boolean;
  has_revenue: boolean;
  avg_order_value: number | null;
  checks: Array<{ id: string; level: string; title: string; detail: string }>;
  column_mapping: Record<string, string | null>;
  uploaded_by_name: string;
  is_sample: boolean;
  is_active: boolean;
  created_at: string;
}

export type NavTab =
  | 'today'
  | 'explain'
  | 'campaigns'
  | 'model'
  | 'check'
  | 'week'
  | 'compare'
  | 'lab'
  | 'copilot'
  | 'pilot'
  | 'settings';

interface AppContextType {
  loadingAuth: boolean;
  user: UserInfo | null;
  workspaces: WorkspaceSummary[];
  workspace: WorkspaceDetail | null;
  datasets: DatasetSnapshotItem[];
  activeTab: NavTab;
  setActiveTab: (t: NavTab) => void;
  /** Attempt to open on the "Booking chance & reasons" page (set from the win-back list). */
  focusAttempt: number | null;
  openAttempt: (idx: number) => void;
  lang: Lang;
  setLang: (l: Lang) => void;
  t: (key: string) => string;
  theme: 'light' | 'dark';
  toggleTheme: () => void;
  toastMsg: string | null;
  showToast: (msg: string) => void;
  uploadModalOpen: boolean;
  setUploadModalOpen: (open: boolean) => void;
  dataVersion: number;
  bumpDataVersion: () => void;
  loginWithToken: (data: { access_token: string; user: UserInfo; workspaces: WorkspaceSummary[] }) => Promise<void>;
  switchDemoRole: (role: 'analyst' | 'approver' | 'admin') => Promise<void>;
  switchWorkspace: (wsId: number) => Promise<void>;
  refreshWorkspaceAndDatasets: () => Promise<void>;
  logout: () => void;
}

const AppContext = createContext<AppContextType | undefined>(undefined);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [loadingAuth, setLoadingAuth] = useState<boolean>(true);
  const [user, setUser] = useState<UserInfo | null>(null);
  const [workspaces, setWorkspaces] = useState<WorkspaceSummary[]>([]);
  const [workspace, setWorkspace] = useState<WorkspaceDetail | null>(null);
  const [datasets, setDatasets] = useState<DatasetSnapshotItem[]>([]);
  const [activeTab, setActiveTab] = useState<NavTab>('today');
  const [focusAttempt, setFocusAttempt] = useState<number | null>(null);
  const openAttempt = (idx: number) => {
    setFocusAttempt(idx);
    setActiveTab('explain');
  };
  const [lang, setLangState] = useState<Lang>(() => (localStorage.getItem('flightpulse.lang') as Lang) || 'en');
  const [theme, setTheme] = useState<'light' | 'dark'>(
    () => (localStorage.getItem('flightpulse.theme.v4') as 'light' | 'dark') || 'light'
  );
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [uploadModalOpen, setUploadModalOpen] = useState<boolean>(false);
  const [dataVersion, setDataVersion] = useState<number>(0);

  const setLang = (l: Lang) => {
    setLangState(l);
    localStorage.setItem('flightpulse.lang', l);
  };

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('flightpulse.theme.v4', theme);
  }, [theme]);

  const toggleTheme = () => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));

  const t = useCallback(
    (key: string) => UI_TEXT[lang][key] || UI_TEXT.en[key] || key,
    [lang]
  );

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => {
      setToastMsg((curr) => (curr === msg ? null : curr));
    }, 3200);
  }, []);

  const bumpDataVersion = useCallback(() => {
    setDataVersion((v) => v + 1);
  }, []);

  const refreshWorkspaceAndDatasets = useCallback(async () => {
    const [wsDetail, dsList] = await Promise.all([
      apiFetch<WorkspaceDetail>('/api/workspaces/current'),
      apiFetch<DatasetSnapshotItem[]>('/api/datasets'),
    ]);
    setWorkspace(wsDetail);
    setDatasets(dsList);
    setStoredWorkspaceId(wsDetail.id);
    bumpDataVersion();
  }, [bumpDataVersion]);

  useEffect(() => {
    const init = async () => {
      const tok = getStoredToken();
      if (!tok) {
        setLoadingAuth(false);
        return;
      }
      try {
        const me = await apiFetch<{ user: UserInfo; workspaces: WorkspaceSummary[] }>('/api/auth/me');
        setUser(me.user);
        setWorkspaces(me.workspaces);
        if (me.workspaces.length > 0 && !getStoredWorkspaceId()) {
          setStoredWorkspaceId(me.workspaces[0].id);
        }
        await refreshWorkspaceAndDatasets();
      } catch {
        setStoredToken(null);
        setUser(null);
      } finally {
        setLoadingAuth(false);
      }
    };
    init();
  }, [refreshWorkspaceAndDatasets]);

  const loginWithToken = async (data: {
    access_token: string;
    user: UserInfo;
    workspaces: WorkspaceSummary[];
  }) => {
    setStoredToken(data.access_token);
    setUser(data.user);
    setWorkspaces(data.workspaces);
    if (data.workspaces.length > 0) {
      setStoredWorkspaceId(data.workspaces[0].id);
    }
    await refreshWorkspaceAndDatasets();
  };

  const switchDemoRole = async (role: 'analyst' | 'approver' | 'admin') => {
    const data = await apiFetch<{
      access_token: string;
      user: UserInfo;
      workspaces: WorkspaceSummary[];
    }>('/api/auth/demo-switch', {
      method: 'POST',
      body: JSON.stringify({ role }),
    });
    await loginWithToken(data);
    showToast(
      lang === 'zh'
        ? `已切换角色：${data.user.full_name} (${role})`
        : `Switched role to ${data.user.full_name} (${role})`
    );
  };

  const switchWorkspace = async (wsId: number) => {
    setStoredWorkspaceId(wsId);
    await refreshWorkspaceAndDatasets();
  };

  const logout = () => {
    setStoredToken(null);
    setStoredWorkspaceId(null);
    setUser(null);
    setWorkspace(null);
    setDatasets([]);
  };

  return (
    <AppContext.Provider
      value={{
        loadingAuth,
        user,
        workspaces,
        workspace,
        datasets,
        activeTab,
        setActiveTab,
        focusAttempt,
        openAttempt,
        lang,
        setLang,
        t,
        theme,
        toggleTheme,
        toastMsg,
        showToast,
        uploadModalOpen,
        setUploadModalOpen,
        dataVersion,
        bumpDataVersion,
        loginWithToken,
        switchDemoRole,
        switchWorkspace,
        refreshWorkspaceAndDatasets,
        logout,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export function useApp(): AppContextType {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
