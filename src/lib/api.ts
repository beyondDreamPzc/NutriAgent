import type {
  AnalyticsSummary,
  DailyLogItem,
  DailyTargets,
  DiningScenario,
  HealthStatus,
  LlmClientOverride,
  MealAnalysisResponse,
  MealPlanResponse,
  UserProfile,
} from '../types';

const SESSION_KEY = 'nutri_agent_session_id';
const PROFILE_KEY = 'nutri_agent_profile_v1';
const LLM_KEY = 'nutri_agent_llm_override_v1';

export const DEFAULT_PROFILE: UserProfile = {
  gender: 'female',
  age: 25,
  heightCm: 164,
  weightKg: 58,
  activity: 'light',
  goal: 'fat_loss',
  preferences: '',
};

export function getOrCreateSessionId(): string {
  const existing = localStorage.getItem(SESSION_KEY);
  if (existing) return existing;
  const fresh = `u-${Math.random().toString(36).slice(2, 10)}-${Date.now().toString(36)}`;
  localStorage.setItem(SESSION_KEY, fresh);
  return fresh;
}

export function loadSavedProfile(): UserProfile {
  try {
    const raw = localStorage.getItem(PROFILE_KEY);
    if (!raw) return DEFAULT_PROFILE;
    return { ...DEFAULT_PROFILE, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_PROFILE;
  }
}

export function saveProfile(profile: UserProfile): void {
  localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
}

export function loadLlmOverride(): LlmClientOverride {
  try {
    const raw = localStorage.getItem(LLM_KEY);
    return raw ? (JSON.parse(raw) as LlmClientOverride) : {};
  } catch {
    return {};
  }
}

export function saveLlmOverride(override: LlmClientOverride): void {
  localStorage.setItem(LLM_KEY, JSON.stringify(override));
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json' },
    ...init,
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error || `请求失败 (${res.status})`);
  }
  return data as T;
}

export function fetchHealth(): Promise<HealthStatus> {
  return requestJson<HealthStatus>('/api/health');
}

export function fetchTargets(profile: UserProfile): Promise<{ targets: DailyTargets }> {
  return requestJson<{ targets: DailyTargets }>('/api/targets', {
    method: 'POST',
    body: JSON.stringify({ profile }),
  });
}

export function analyzeMeal(params: {
  sessionId: string;
  inputText: string;
  mealTypeHint?: 'breakfast' | 'lunch' | 'dinner' | 'snack';
  imageDataUrl?: string;
  profile: UserProfile;
  llmOverride?: LlmClientOverride;
}): Promise<MealAnalysisResponse> {
  return requestJson<MealAnalysisResponse>('/api/analyze', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export function generateMealPlan(params: {
  sessionId: string;
  profile: UserProfile;
  scenario: DiningScenario;
  budgetYuan?: number;
  remainingKcal?: number;
  remainingProteinG?: number;
  note?: string;
  llmOverride?: LlmClientOverride;
}): Promise<MealPlanResponse> {
  return requestJson<MealPlanResponse>('/api/plan', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export function submitFeedback(params: {
  analysisId: string;
  sessionId: string;
  rating: 1 | -1;
  tags: string[];
  comment?: string;
}): Promise<{ ok: boolean }> {
  return requestJson<{ ok: boolean }>('/api/feedback', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export function fetchDailyLogs(sessionId: string): Promise<{ logs: DailyLogItem[] }> {
  return requestJson<{ logs: DailyLogItem[] }>(`/api/logs?sessionId=${encodeURIComponent(sessionId)}`);
}

export function addDailyLog(params: {
  sessionId: string;
  mealType: string;
  summary: string;
  totalKcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
}): Promise<{ item: DailyLogItem }> {
  return requestJson<{ item: DailyLogItem }>('/api/logs', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export function removeDailyLog(id: string, sessionId: string): Promise<{ ok: boolean }> {
  return requestJson<{ ok: boolean }>(
    `/api/logs/${encodeURIComponent(id)}?sessionId=${encodeURIComponent(sessionId)}`,
    { method: 'DELETE' }
  );
}

export function fetchAnalytics(): Promise<AnalyticsSummary> {
  return requestJson<AnalyticsSummary>('/api/analytics');
}
