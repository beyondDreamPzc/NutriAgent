import { useEffect, useRef, useState } from 'react';
import {
  BookmarkCheck,
  CalendarCheck,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Cpu,
  ShieldAlert,
  ShoppingBag,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { addDailyLog, generateMealPlan, removeDailyLog } from '../lib/api';
import { copyTextSafely } from '../lib/clipboard';
import type {
  DailyLogItem,
  DailyTargets,
  DiningScenario,
  LlmClientOverride,
  MealPlanResponse,
  PlannedMealOption,
  UserProfile,
} from '../types';

interface MealPlannerProps {
  sessionId: string;
  profile: UserProfile;
  targets: DailyTargets | null;
  logs: DailyLogItem[];
  llmOverride: LlmClientOverride;
  onRefreshLogs: () => void;
}

const SCENARIOS: Array<{ value: DiningScenario; label: string; desc: string }> = [
  { value: 'takeout', label: '外卖点单', desc: '避开重油重盐套路' },
  { value: 'canteen', label: '食堂打饭', desc: '窗口选菜与主食控量' },
  { value: 'convenience', label: '便利店救急', desc: '7-11/罗森高蛋白组合' },
  { value: 'home_cook', label: '快手自炊', desc: '15分钟低脂备餐' },
];

function inferMealTypeFromLabel(mealTime: string): 'breakfast' | 'lunch' | 'dinner' | 'snack' {
  if (mealTime.includes('早')) return 'breakfast';
  if (mealTime.includes('午')) return 'lunch';
  if (mealTime.includes('晚')) return 'dinner';
  if (mealTime.includes('加餐')) return 'snack';
  return 'lunch';
}

export function MealPlanner({
  sessionId,
  profile,
  targets,
  logs,
  llmOverride,
  onRefreshLogs,
}: MealPlannerProps) {
  const [scenario, setScenario] = useState<DiningScenario>('takeout');
  const [budgetYuan, setBudgetYuan] = useState<string>('35');
  const [useRemaining, setUseRemaining] = useState<boolean>(false);
  const [note, setNote] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [plan, setPlan] = useState<MealPlanResponse | null>(null);
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [loggedMealIndices, setLoggedMealIndices] = useState<number[]>([]);
  const [traceOpen, setTraceOpen] = useState(false);

  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (logs.length === 0 && useRemaining) {
      setUseRemaining(false);
    }
  }, [logs.length, useRemaining]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const consumedKcal = logs.reduce((sum, l) => sum + l.totalKcal, 0);
  const consumedProtein = Math.round(logs.reduce((sum, l) => sum + l.proteinG, 0) * 10) / 10;
  const targetKcal = targets?.targetKcal ?? 1600;
  const targetProtein = targets?.proteinG ?? 100;
  const remainingKcal = Math.max(0, targetKcal - consumedKcal);
  const remainingProtein = Math.max(0, Math.round(targetProtein - consumedProtein));
  const progressPct = Math.min(100, Math.round((consumedKcal / Math.max(1, targetKcal)) * 100));

  async function handleGenerate() {
    setLoading(true);
    setError(null);
    setLoggedMealIndices([]);
    try {
      const res = await generateMealPlan({
        sessionId,
        profile,
        scenario,
        budgetYuan: Number(budgetYuan) || undefined,
        remainingKcal: useRemaining && remainingKcal > 250 ? remainingKcal : undefined,
        remainingProteinG: useRemaining && remainingProtein > 15 ? remainingProtein : undefined,
        note: note.trim() || undefined,
        llmOverride,
      });
      setPlan(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : '生成配餐失败');
    } finally {
      setLoading(false);
    }
  }

  async function handleDeleteLog(id: string) {
    setDeletingId(id);
    setError(null);
    try {
      await removeDailyLog(id, sessionId);
      onRefreshLogs();
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除打卡记录失败，请重试');
    } finally {
      setDeletingId(null);
    }
  }

  async function handleAdoptMeal(meal: PlannedMealOption, idx: number) {
    if (loggedMealIndices.includes(idx)) return;
    setError(null);
    try {
      await addDailyLog({
        sessionId,
        mealType: inferMealTypeFromLabel(meal.mealTime),
        summary: `${meal.title} (${meal.mealTime})`,
        totalKcal: meal.kcal,
        proteinG: meal.proteinG,
        carbsG: meal.carbsG,
        fatG: meal.fatG,
      });
      setLoggedMealIndices((prev) => [...prev, idx]);
      onRefreshLogs();
    } catch (err) {
      setError(err instanceof Error ? err.message : '记入打卡失败，请重试');
    }
  }

  async function handleCopyOrder(text: string, idx: number) {
    const ok = await copyTextSafely(text);
    if (ok) {
      setCopiedIdx(idx);
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopiedIdx(null), 1800);
    }
  }

  return (
    <div className="space-y-5">
      {/* Daily Budget & Log Tracker */}
      <section
        aria-label="今日热量与饮食打卡"
        className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:p-5 shadow-xs"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CalendarCheck className="h-4 w-4 text-[var(--color-primary)]" />
            <h2 className="text-base font-semibold">今日热量预算与打卡</h2>
          </div>
          <span className="text-xs text-[var(--text-secondary)] tabular-nums">
            已记录 {logs.length} 餐 · 剩余{' '}
            <strong className="text-[var(--color-primary)]">{remainingKcal} kcal</strong>
          </span>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
          <div className="rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] p-3">
            <div className="text-xs text-[var(--text-secondary)]">已摄入 / 目标热量</div>
            <div className="mt-1 text-base font-bold tabular-nums">
              {consumedKcal}{' '}
              <span className="text-xs font-normal text-[var(--text-secondary)]">/ {targetKcal} kcal</span>
            </div>
          </div>
          <div className="rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] p-3">
            <div className="text-xs text-[var(--text-secondary)]">已摄入 / 目标蛋白</div>
            <div className="mt-1 text-base font-bold tabular-nums">
              {consumedProtein}g{' '}
              <span className="text-xs font-normal text-[var(--text-secondary)]">/ {targetProtein}g</span>
            </div>
          </div>
          <div className="col-span-2 sm:col-span-1 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] p-3 flex flex-col justify-center">
            <div className="flex justify-between text-xs text-[var(--text-secondary)] mb-1.5 tabular-nums">
              <span>今日预算进度</span>
              <span>{progressPct}%</span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
              <div
                style={{ width: `${progressPct}%` }}
                className={`h-full rounded-full transition-all ${
                  consumedKcal > targetKcal ? 'bg-amber-500' : 'bg-[var(--color-primary)]'
                }`}
              />
            </div>
          </div>
        </div>

        {logs.length > 0 ? (
          <ul className="mt-3 divide-y divide-[var(--border-subtle)] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
            {logs.map((log) => (
              <li key={log.id} className="flex items-center justify-between gap-3 px-3 py-2.5 text-xs">
                <div className="min-w-0">
                  <span className="font-medium text-[var(--text-primary)]">{log.summary}</span>
                  <span className="ml-2 text-[var(--text-secondary)] tabular-nums">
                    {log.totalKcal} kcal · P {log.proteinG}g / C {log.carbsG}g / F {log.fatG}g
                  </span>
                </div>
                <button
                  type="button"
                  disabled={deletingId === log.id}
                  onClick={() => void handleDeleteLog(log.id)}
                  aria-label={`删除 ${log.summary}`}
                  className="rounded-lg p-1 text-[var(--text-secondary)] hover:bg-white hover:text-red-600 disabled:opacity-40"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-xs text-[var(--text-secondary)]">
            今天还没有打卡记录。你可以在「膳食分析」里点击“记入今日打卡”，或直接采纳下方配餐方案打卡。
          </p>
        )}
      </section>

      {/* Scenario Planner Config */}
      <section
        aria-label="场景化智能配餐生成"
        className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:p-5 shadow-xs space-y-4"
      >
        <div className="flex items-center gap-2">
          <ShoppingBag className="h-4 w-4 text-[var(--color-primary)]" />
          <h2 className="text-base font-semibold">场景化配餐方案生成器</h2>
        </div>

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          {SCENARIOS.map((item) => {
            const active = scenario === item.value;
            return (
              <button
                key={item.value}
                type="button"
                aria-pressed={active}
                onClick={() => setScenario(item.value)}
                className={`rounded-xl border p-3 text-left transition ${
                  active
                    ? 'border-[var(--color-primary)] bg-emerald-50/70 text-[var(--color-primary)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-subtle)]'
                }`}
              >
                <div className="text-xs font-semibold">{item.label}</div>
                <div className="mt-0.5 text-[11px] text-[var(--text-secondary)]">{item.desc}</div>
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label htmlFor="plan-budget" className="block text-xs text-[var(--text-secondary)] mb-1">
              单餐/单日预算（元，可选）
            </label>
            <input
              id="plan-budget"
              type="number"
              min={10}
              max={300}
              value={budgetYuan}
              onChange={(e) => setBudgetYuan(e.target.value)}
              className="w-full rounded-xl border border-[var(--border-subtle)] px-3 py-2 text-sm tabular-nums"
            />
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="plan-note" className="block text-xs text-[var(--text-secondary)] mb-1">
              补充需求（例如：今天晚上有跑步、不想吃沙拉、想吃热汤）
            </label>
            <input
              id="plan-note"
              type="text"
              maxLength={400}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="可选：输入口味偏好或作息安排..."
              className="w-full rounded-xl border border-[var(--border-subtle)] px-3 py-2 text-sm"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="inline-flex items-center gap-2 text-xs text-[var(--text-primary)] cursor-pointer">
            <input
              type="checkbox"
              checked={useRemaining}
              onChange={(e) => setUseRemaining(e.target.checked)}
              disabled={logs.length === 0}
              className="h-4 w-4 rounded accent-[var(--color-primary)]"
            />
            <span>
              仅按今日剩余预算规划（当前剩余 {remainingKcal} kcal，需先有打卡记录）
            </span>
          </label>

          <button
            type="button"
            disabled={loading}
            onClick={() => void handleGenerate()}
            className="inline-flex items-center gap-2 rounded-xl bg-[var(--color-primary)] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[var(--color-primary-hover)] disabled:opacity-60"
          >
            <Sparkles className="h-4 w-4" />
            <span>{loading ? '正在规划搭配...' : '生成可直接照吃的配餐'}</span>
          </button>
        </div>

        {error && (
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {error}
          </div>
        )}
      </section>

      {/* Generated Plan */}
      {plan && (
        <div className="space-y-4">
          {plan.guardrail.triggered && (
            <section
              role="status"
              className={`rounded-2xl border p-4 flex items-start gap-3 ${
                plan.guardrail.severity === 'medical_boundary'
                  ? 'border-red-300 bg-red-50 text-red-900'
                  : 'border-amber-300 bg-amber-50 text-amber-950'
              }`}
            >
              <ShieldAlert className="h-5 w-5 shrink-0 mt-0.5" />
              <div className="text-xs leading-relaxed">
                <div className="font-semibold mb-0.5">安全边界与健康提示</div>
                <p>{plan.guardrail.bannerMessage}</p>
              </div>
            </section>
          )}

          <section
            aria-label="生成的配餐方案"
            className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-xs space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="rounded-full bg-[var(--bg-subtle)] px-2.5 py-0.5 text-xs font-medium text-[var(--color-primary)]">
                  {plan.scenarioLabel} · {plan.meta.mode === 'live_llm' ? plan.meta.model : '本地策略引擎'}
                </span>
                <h3 className="mt-1.5 text-lg font-bold">{plan.headline}</h3>
              </div>
              <span className="text-xs text-[var(--text-secondary)] tabular-nums">
                耗时 {plan.meta.latencyMs}ms
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {plan.meals.map((m, idx) => {
                const adopted = loggedMealIndices.includes(idx);
                return (
                  <div
                    key={idx}
                    className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4 flex flex-col justify-between space-y-2.5"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[var(--color-primary)]">
                          {m.mealTime}
                        </span>
                        <span className="text-xs font-semibold tabular-nums text-[var(--text-primary)]">
                          {m.kcal} kcal · 蛋白 {m.proteinG}g
                          {m.estimatedCostYuan ? ` · 约 ¥${m.estimatedCostYuan}` : ''}
                        </span>
                      </div>
                      <div className="mt-1 text-sm font-bold">{m.title}</div>
                      <div className="mt-2 rounded-lg bg-white border border-[var(--border-subtle)] p-2.5 text-xs leading-relaxed text-[var(--text-primary)]">
                        {m.orderText}
                      </div>
                      <p className="mt-2 text-xs text-[var(--text-secondary)]">{m.whyItFits}</p>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <span className="text-[11px] text-[var(--text-secondary)] tabular-nums">
                        碳水 {m.carbsG}g / 脂肪 {m.fatG}g
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={adopted}
                          onClick={() => void handleAdoptMeal(m, idx)}
                          className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
                            adopted
                              ? 'border-emerald-200 bg-emerald-50 text-[var(--color-primary)]'
                              : 'border-[var(--color-primary)] bg-white text-[var(--color-primary)] hover:bg-emerald-50'
                          }`}
                        >
                          <BookmarkCheck className="h-3 w-3" />
                          <span>{adopted ? '已打卡' : '记入打卡'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleCopyOrder(m.orderText, idx)}
                          className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-white px-2.5 py-1 text-[11px] font-medium hover:bg-[var(--bg-subtle)]"
                        >
                          {copiedIdx === idx ? (
                            <>
                              <Check className="h-3 w-3 text-emerald-600" />
                              <span>已复制</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" />
                              <span>复制点单</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="rounded-xl bg-[var(--bg-subtle)] p-3.5">
              <div className="text-xs font-semibold text-[var(--text-primary)] mb-1.5">
                外食避坑与执行小贴士
              </div>
              <ul className="list-disc pl-4 space-y-1 text-xs text-[var(--text-secondary)]">
                {plan.shoppingOrOrderingTips.map((tip, i) => (
                  <li key={i}>{tip}</li>
                ))}
              </ul>
            </div>

            {plan.agentTrace.length > 0 && (
              <div className="border-t border-[var(--border-subtle)] pt-2">
                <button
                  type="button"
                  aria-expanded={traceOpen}
                  onClick={() => setTraceOpen((v) => !v)}
                  className="flex w-full items-center justify-between text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <Cpu className="h-3.5 w-3.5 text-[var(--color-primary)]" />
                    <span>配餐 Agent 工作流透视（{plan.agentTrace.length} 步）</span>
                  </span>
                  {traceOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                </button>

                {traceOpen && (
                  <ol className="mt-3 space-y-2">
                    {plan.agentTrace.map((t) => (
                      <li
                        key={t.step}
                        className="rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] p-2.5 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-[var(--text-primary)]">
                            Step {t.step}: {t.name}
                          </span>
                          <span className="text-[11px] text-[var(--text-secondary)] tabular-nums">
                            {t.tool ? `${t.tool} · ` : ''}
                            {t.durationMs}ms
                          </span>
                        </div>
                        <p className="mt-1 text-[var(--text-secondary)]">{t.detail}</p>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
