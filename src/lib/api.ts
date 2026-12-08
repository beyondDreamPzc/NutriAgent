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

const memoryStorage = new Map<string, string>();

function safeGetItem(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return memoryStorage.get(key) ?? null;
  }
}

function safeSetItem(key: string, value: string): void {
  memoryStorage.set(key, value);
  try {
    localStorage.setItem(key, value);
  } catch {
    // Ignore storage quota/privacy-mode errors in restricted webviews
  }
}

export function getLocalDateString(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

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
  const existing = safeGetItem(SESSION_KEY);
  if (existing) return existing;
  const fresh = `u-${Math.random().toString(36).slice(2, 10)}-${Date.now().toString(36)}`;
  safeSetItem(SESSION_KEY, fresh);
  return fresh;
}

export function loadSavedProfile(): UserProfile {
  try {
    const raw = safeGetItem(PROFILE_KEY);
    if (!raw) return DEFAULT_PROFILE;
    return { ...DEFAULT_PROFILE, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_PROFILE;
  }
}

export function saveProfile(profile: UserProfile): void {
  safeSetItem(PROFILE_KEY, JSON.stringify(profile));
}

export function loadLlmOverride(): LlmClientOverride {
  try {
    const raw = safeGetItem(LLM_KEY);
    return raw ? (JSON.parse(raw) as LlmClientOverride) : {};
  } catch {
    return {};
  }
}

export function saveLlmOverride(override: LlmClientOverride): void {
  safeSetItem(LLM_KEY, JSON.stringify(override));
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (!headers.has('Content-Type') && init?.body) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, {
    ...init,
    headers,
  });

  const rawText = await res.text();
  let data: unknown = null;
  if (rawText) {
    try {
      data = JSON.parse(rawText);
    } catch {
      if (!res.ok) {
        throw new Error(`服务端响应异常 (${res.status})`);
      }
      throw new Error('服务端返回了非 JSON 数据');
    }
  }

  if (!res.ok) {
    const errMsg =
      data && typeof data === 'object' && 'error' in data && typeof (data as { error?: unknown }).error === 'string'
        ? (data as { error: string }).error
        : `请求失败 (${res.status})`;
    throw new Error(errMsg);
  }
  return data as T;
}

export function fetchHealth(signal?: AbortSignal): Promise<HealthStatus> {
  return requestJson<HealthStatus>('/api/health', { signal });
}

export function fetchTargets(
  profile: UserProfile,
  signal?: AbortSignal
): Promise<{ targets: DailyTargets }> {
  return requestJson<{ targets: DailyTargets }>('/api/targets', {
    method: 'POST',
    body: JSON.stringify({ profile }),
    signal,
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
}): Promise<{ ok: boolean; updated?: boolean }> {
  return requestJson<{ ok: boolean; updated?: boolean }>('/api/feedback', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export function fetchDailyLogs(sessionId: string): Promise<{ logs: DailyLogItem[] }> {
  const logDate = getLocalDateString();
  return requestJson<{ logs: DailyLogItem[] }>(
    `/api/logs?sessionId=${encodeURIComponent(sessionId)}&logDate=${encodeURIComponent(logDate)}`
  );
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
    body: JSON.stringify({
      ...params,
      logDate: getLocalDateString(),
    }),
  });
}

export function removeDailyLog(id: string, sessionId: string): Promise<{ ok: boolean }> {
  return requestJson<{ ok: boolean }>(
    `/api/logs/${encodeURIComponent(id)}?sessionId=${encodeURIComponent(sessionId)}`,
    { method: 'DELETE' }
  );
}

export function fetchAnalytics(signal?: AbortSignal): Promise<AnalyticsSummary> {
  return requestJson<AnalyticsSummary>('/api/analytics', { signal });
}

export async function fetchAnalyticsExportMarkdown(): Promise<string> {
  const res = await fetch('/api/analytics/export');
  if (!res.ok) {
    throw new Error(`导出日报失败 (${res.status})`);
  }
  return res.text();
}
