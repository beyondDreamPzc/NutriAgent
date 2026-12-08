import { useCallback, useEffect, useMemo, useState } from 'react';
import { BarChart3, CalendarCheck, Leaf, Settings, Utensils } from 'lucide-react';
import { AnalyticsDashboard } from './components/AnalyticsDashboard';
import { MealAnalyzer } from './components/MealAnalyzer';
import { MealPlanner } from './components/MealPlanner';
import { ProfileBar } from './components/ProfileBar';
import { SettingsModal } from './components/SettingsModal';
import {
  fetchDailyLogs,
  fetchHealth,
  fetchTargets,
  getOrCreateSessionId,
  loadLlmOverride,
  loadSavedProfile,
  saveLlmOverride,
  saveProfile,
} from './lib/api';
import type {
  DailyLogItem,
  DailyTargets,
  HealthStatus,
  LlmClientOverride,
  UserProfile,
} from './types';

type TabId = 'analyze' | 'plan' | 'analytics';

export function App() {
  const [sessionId] = useState<string>(() => getOrCreateSessionId());
  const [activeTab, setActiveTab] = useState<TabId>('analyze');
  const [profile, setProfile] = useState<UserProfile>(() => loadSavedProfile());
  const [targets, setTargets] = useState<DailyTargets | null>(null);
  const [logs, setLogs] = useState<DailyLogItem[]>([]);
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [llmOverride, setLlmOverride] = useState<LlmClientOverride>(() => loadLlmOverride());
  const [settingsOpen, setSettingsOpen] = useState(false);

  const refreshLogs = useCallback(async () => {
    try {
      const res = await fetchDailyLogs(sessionId);
      setLogs(res.logs);
    } catch {
      // ignore initial log fetch errors
    }
  }, [sessionId]);

  useEffect(() => {
    const controller = new AbortController();
    void fetchHealth(controller.signal).then(setHealth).catch(() => {});
    void refreshLogs();
    return () => controller.abort();
  }, [refreshLogs]);

  // Persist full profile (including preferences) immediately
  useEffect(() => {
    saveProfile(profile);
  }, [profile]);

  // Only recalculate BMR/TDEE when metabolic fields change, with debounce & cancellation
  const metabolicKey = useMemo(
    () =>
      `${profile.gender}|${profile.age}|${profile.heightCm}|${profile.weightKg}|${profile.activity}|${profile.goal}`,
    [profile.gender, profile.age, profile.heightCm, profile.weightKg, profile.activity, profile.goal]
  );

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void fetchTargets(profile, controller.signal)
        .then((res) => setTargets(res.targets))
        .catch(() => {});
    }, 180);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [metabolicKey]);

  const overrideAllowed = health?.allowClientKeyOverride !== false;
  const activeOverride = overrideAllowed ? llmOverride : {};

  const effectiveMode =
    activeOverride.provider === 'demo'
      ? '演示模式'
      : activeOverride.apiKey
        ? `自定义 (${activeOverride.model || 'LLM'})`
        : health?.llmMode === 'live_llm'
          ? `在线 (${health.model})`
          : '演示模式';

  const effectiveVisionSupported = useMemo(() => {
    if (activeOverride.provider === 'demo') return false;
    if (activeOverride.apiKey) {
      if (activeOverride.provider === 'gemini') return true;
      const model = activeOverride.model || '';
      return /gpt-4o|gpt-4\.1|gemini|vl|vision|claude-3|claude-sonnet/i.test(model);
    }
    return Boolean(health?.visionSupported);
  }, [activeOverride, health]);

  return (
    <div className="min-h-screen flex flex-col">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-[var(--border-subtle)] bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--color-primary)] text-white shadow-xs">
              <Leaf className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-base font-bold tracking-tight text-[var(--text-primary)] truncate">
                  轻食策 NutriAgent
                </h1>
                <span className="rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px] font-medium text-[var(--color-primary)] truncate max-w-[140px] sm:max-w-none">
                  {effectiveMode}
                </span>
              </div>
              <p className="text-[11px] text-[var(--text-secondary)] truncate">
                AI 膳食营养分析 · 场景化配餐 · 安全边界护栏
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
          >
            <Settings className="h-3.5 w-3.5" />
            <span>模型配置</span>
          </button>
        </div>

        {/* Navigation Tabs */}
        <nav
          aria-label="主导航"
          role="tablist"
          className="mx-auto flex max-w-5xl gap-1 overflow-x-auto px-4 pb-2"
        >
          {(
            [
              { id: 'analyze', label: '膳食分析', icon: Utensils },
              { id: 'plan', label: `智能配餐 & 打卡 (${logs.length})`, icon: CalendarCheck },
              { id: 'analytics', label: '产品数据看板', icon: BarChart3 },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                id={`tab-${tab.id}`}
                role="tab"
                aria-selected={active}
                aria-controls={`panel-${tab.id}`}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                  active
                    ? 'bg-[var(--color-primary)] text-white shadow-xs'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>
      </header>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-5 space-y-5">
        {activeTab !== 'analytics' && (
          <ProfileBar profile={profile} targets={targets} onChange={setProfile} />
        )}

        {/* Keep analyze and plan panels mounted to preserve analysis/plan state across tab switches */}
        <div
          id="panel-analyze"
          role="tabpanel"
          aria-labelledby="tab-analyze"
          hidden={activeTab !== 'analyze'}
        >
          <MealAnalyzer
            sessionId={sessionId}
            profile={profile}
            llmOverride={activeOverride}
            visionSupported={effectiveVisionSupported}
            onLoggedMeal={() => void refreshLogs()}
            onNavigateToPlan={() => setActiveTab('plan')}
          />
        </div>

        <div
          id="panel-plan"
          role="tabpanel"
          aria-labelledby="tab-plan"
          hidden={activeTab !== 'plan'}
        >
          <MealPlanner
            sessionId={sessionId}
            profile={profile}
            targets={targets}
            logs={logs}
            llmOverride={activeOverride}
            onRefreshLogs={() => void refreshLogs()}
          />
        </div>

        {activeTab === 'analytics' && (
          <div id="panel-analytics" role="tabpanel" aria-labelledby="tab-analytics">
            <AnalyticsDashboard />
          </div>
        )}
      </main>

      <footer className="border-t border-[var(--border-subtle)] bg-white py-4 px-4 text-center text-[11px] text-[var(--text-secondary)]">
        轻食策 NutriAgent · 营养估算与配餐建议仅供日常膳食管理参考，不替代注册营养师或临床医生的医疗诊断。
      </footer>

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        health={health}
        override={llmOverride}
        onSave={(next) => {
          setLlmOverride(next);
          saveLlmOverride(next);
        }}
      />
    </div>
  );
}

export default App;
