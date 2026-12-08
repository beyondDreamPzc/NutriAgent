import { useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BookmarkCheck,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Cpu,
  Database,
  Send,
  ShieldAlert,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  Utensils,
} from 'lucide-react';
import { addDailyLog, analyzeMeal, submitFeedback } from '../lib/api';
import { copyTextSafely } from '../lib/clipboard';
import type { LlmClientOverride, MealAnalysisResponse, UserProfile } from '../types';

interface MealAnalyzerProps {
  sessionId: string;
  profile: UserProfile;
  llmOverride: LlmClientOverride;
  visionSupported: boolean;
  onLoggedMeal: () => void;
  onNavigateToPlan: () => void;
}

const SAMPLE_MEALS = [
  { label: '黄焖鸡米饭 + 冰红茶', mealType: 'lunch' as const },
  { label: '麻辣烫一碗 + 冰美式', mealType: 'lunch' as const },
  { label: '鸡胸肉沙拉 + 无糖拿铁', mealType: 'dinner' as const },
  { label: '隆江猪脚饭 + 珍珠奶茶', mealType: 'lunch' as const },
  { label: '鲜肉包子2个 + 无糖豆浆 + 鸡蛋', mealType: 'breakfast' as const },
];

const FEEDBACK_TAGS = ['估算很准', '建议很实用', '热量偏高', '热量偏低', '不够贴合口味'];

function getDefaultMealType(): 'breakfast' | 'lunch' | 'dinner' | 'snack' {
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 10) return 'breakfast';
  if (hour >= 10 && hour < 14) return 'lunch';
  if (hour >= 17 && hour < 22) return 'dinner';
  return 'snack';
}

async function compressImageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxSide = 960;
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.8));
      };
      img.onerror = () => reject(new Error('图片解析失败'));
      img.src = String(reader.result);
    };
    reader.onerror = () => reject(new Error('读取图片失败'));
    reader.readAsDataURL(file);
  });
}

export function MealAnalyzer({
  sessionId,
  profile,
  llmOverride,
  visionSupported,
  onLoggedMeal,
  onNavigateToPlan,
}: MealAnalyzerProps) {
  const [inputText, setInputText] = useState('');
  const [mealType, setMealType] = useState<'breakfast' | 'lunch' | 'dinner' | 'snack'>(() =>
    getDefaultMealType()
  );
  const [imageDataUrl, setImageDataUrl] = useState<string | undefined>(undefined);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<MealAnalysisResponse | null>(null);
  const [traceOpen, setTraceOpen] = useState(false);
  const [loggingMeal, setLoggingMeal] = useState(false);
  const [loggedDone, setLoggedDone] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [copiedNextMeal, setCopiedNextMeal] = useState(false);

  // Feedback state
  const [rating, setRating] = useState<1 | -1 | null>(null);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [comment, setComment] = useState('');
  const [feedbackSubmitting, setFeedbackSubmitting] = useState(false);
  const [feedbackSent, setFeedbackSent] = useState(false);
  const [feedbackDirty, setFeedbackDirty] = useState(false);

  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  async function handleImageChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    // Reset value so re-selecting the same image works after removal
    e.target.value = '';
    if (!file) return;
    if (file.size > 15 * 1024 * 1024) {
      setError('原图体积超过 15MB，请选择更小的餐食照片');
      return;
    }
    try {
      const compressed = await compressImageToDataUrl(file);
      setImageDataUrl(compressed);
      setError(null);
    } catch {
      setError('图片读取失败，请换一张或直接文字描述餐食');
    }
  }

  async function runAnalyze(
    customText?: string,
    customType?: 'breakfast' | 'lunch' | 'dinner' | 'snack'
  ) {
    const textToAnalyze = (customText ?? inputText).trim();
    if (!textToAnalyze && !imageDataUrl) {
      setError('请输入本餐吃了什么，或点击下方常见示例一键体验');
      return;
    }

    setLoading(true);
    setError(null);
    setActionError(null);
    setLoggedDone(false);
    setRating(null);
    setSelectedTags([]);
    setComment('');
    setFeedbackSent(false);
    setFeedbackDirty(false);

    try {
      const res = await analyzeMeal({
        sessionId,
        inputText: textToAnalyze,
        mealTypeHint: customType ?? mealType,
        imageDataUrl,
        profile,
        llmOverride,
      });
      setResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : '分析失败，请重试');
    } finally {
      setLoading(false);
    }
  }

  function handleTextareaKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !loading) {
      e.preventDefault();
      void runAnalyze();
    }
  }

  async function handleLogMeal() {
    if (!result || loggedDone || loggingMeal) return;
    setLoggingMeal(true);
    setActionError(null);
    try {
      await addDailyLog({
        sessionId,
        mealType: result.mealType,
        summary: result.mealTitle,
        totalKcal: result.summary.totalKcal,
        proteinG: result.summary.proteinG,
        carbsG: result.summary.carbsG,
        fatG: result.summary.fatG,
      });
      setLoggedDone(true);
      onLoggedMeal();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : '打卡保存失败，请重试');
    } finally {
      setLoggingMeal(false);
    }
  }

  async function handleSendFeedback(chosenRating: 1 | -1) {
    if (!result || feedbackSubmitting) return;
    setRating(chosenRating);
    setFeedbackSubmitting(true);
    setActionError(null);
    try {
      await submitFeedback({
        analysisId: result.analysisId,
        sessionId,
        rating: chosenRating,
        tags: selectedTags,
        comment,
      });
      setFeedbackSent(true);
      setFeedbackDirty(false);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : '反馈提交失败，请重试');
    } finally {
      setFeedbackSubmitting(false);
    }
  }

  async function handleCopyNextMeal() {
    if (!result) return;
    const text = `${result.nextMealSuggestion.title}（约 ${result.nextMealSuggestion.estimatedKcal} kcal / 蛋白 ${result.nextMealSuggestion.proteinG}g）：${result.nextMealSuggestion.dishes.join(' + ')}`;
    const ok = await copyTextSafely(text);
    if (ok) {
      setCopiedNextMeal(true);
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopiedNextMeal(false), 1800);
    }
  }

  return (
    <div className="space-y-5">
      {/* Input Card */}
      <section
        aria-label="餐食输入与识别"
        className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:p-5 shadow-xs"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2">
            <Utensils className="h-4 w-4 text-[var(--color-primary)]" />
            <h2 className="text-base font-semibold">记一餐 · AI 膳食诊断与下顿纠偏</h2>
          </div>

          <div className="flex items-center gap-1 rounded-xl bg-[var(--bg-subtle)] p-1">
            {(
              [
                ['breakfast', '早餐'],
                ['lunch', '午餐'],
                ['dinner', '晚餐'],
                ['snack', '加餐'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                aria-pressed={mealType === val}
                onClick={() => setMealType(val)}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                  mealType === val
                    ? 'bg-white text-[var(--color-primary)] shadow-xs'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <label htmlFor="meal-input" className="sr-only">
          输入这一餐吃了什么
        </label>
        <textarea
          id="meal-input"
          rows={3}
          maxLength={1200}
          value={inputText}
          onChange={(e) => setInputText(e.target.value)}
          onKeyDown={handleTextareaKeyDown}
          placeholder="像发微信一样描述你吃了什么（含饮品/份量更准，支持 Ctrl+Enter 提交）：例如“中午吃了黄焖鸡米饭小份，少放土豆，配了一瓶冰红茶”"
          className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-sm leading-relaxed placeholder:text-[var(--text-secondary)]/70"
        />

        {imageDataUrl && (
          <div className="mt-3 flex items-center gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-2.5">
            <img
              src={imageDataUrl}
              alt="待识别餐食照片"
              className="h-14 w-14 rounded-lg object-cover border border-white"
            />
            <div className="flex-1 text-xs text-[var(--text-secondary)]">
              {visionSupported ? (
                <span className="text-emerald-800">
                  已附加餐食照片 · 当前模型支持视觉识别，可直接开始分析。
                </span>
              ) : (
                <span>
                  已附加餐食照片 · 当前为纯文本/演示模式，建议同时补充简短文字说明（或在「模型配置」切换至 Gemini / GPT-4o 开启拍照直识）。
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setImageDataUrl(undefined)}
              aria-label="移除图片"
              className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-white hover:text-red-600"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        )}

        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-white px-3 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]">
              <Camera className="h-3.5 w-3.5 text-[var(--color-primary)]" />
              <span>上传餐食照</span>
              <input
                type="file"
                accept="image/*"
                onChange={handleImageChange}
                className="sr-only"
              />
            </label>
            <span className="text-xs text-[var(--text-secondary)]">快捷试一试：</span>
            {SAMPLE_MEALS.slice(0, 3).map((s) => (
              <button
                key={s.label}
                type="button"
                disabled={loading}
                onClick={() => {
                  setInputText(s.label);
                  setMealType(s.mealType);
                  void runAnalyze(s.label, s.mealType);
                }}
                className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1 text-xs text-[var(--text-secondary)] transition hover:border-[var(--color-primary)] hover:text-[var(--color-primary)] disabled:opacity-50"
              >
                {s.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={() => void runAnalyze()}
            className="inline-flex items-center gap-2 rounded-xl bg-[var(--color-primary)] px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-[var(--color-primary-hover)] disabled:opacity-60"
          >
            <Sparkles className="h-4 w-4" />
            <span>{loading ? 'Agent 拆解计算中...' : '开始营养分析'}</span>
          </button>
        </div>

        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {SAMPLE_MEALS.slice(3).map((s) => (
            <button
              key={s.label}
              type="button"
              disabled={loading}
              onClick={() => {
                setInputText(s.label);
                setMealType(s.mealType);
                void runAnalyze(s.label, s.mealType);
              }}
              className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1 text-xs text-[var(--text-secondary)] transition hover:border-[var(--color-primary)] hover:text-[var(--color-primary)] disabled:opacity-50"
            >
              {s.label}
            </button>
          ))}
        </div>

        {error && (
          <div
            role="alert"
            className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
          >
            {error}
          </div>
        )}
      </section>

      {/* Loading Skeleton */}
      {loading && (
        <section
          aria-busy="true"
          className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-3"
        >
          <div className="flex items-center gap-2 text-sm font-medium text-[var(--color-primary)]">
            <Cpu className="h-4 w-4 animate-pulse" />
            <span>正在执行 5 步 Agent 工作流：目标计算 → 安全护栏 → 营养库核验 → 食材拆解 → 纠偏建议</span>
          </div>
          <div className="h-4 w-2/3 animate-pulse rounded bg-[var(--bg-subtle)]" />
          <div className="h-24 w-full animate-pulse rounded-xl bg-[var(--bg-subtle)]" />
        </section>
      )}

      {/* Result Section */}
      {result && !loading && (
        <div className="space-y-4">
          {actionError && (
            <div
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
            >
              {actionError}
            </div>
          )}

          {/* Guardrail Banner */}
          {result.guardrail.triggered && (
            <section
              role="status"
              className={`rounded-2xl border p-4 flex items-start gap-3 ${
                result.guardrail.severity === 'medical_boundary'
                  ? 'border-red-300 bg-red-50 text-red-900'
                  : 'border-amber-300 bg-amber-50 text-amber-950'
              }`}
            >
              <ShieldAlert className="h-5 w-5 shrink-0 mt-0.5" />
              <div className="text-xs leading-relaxed">
                <div className="font-semibold mb-0.5">安全边界与健康提示</div>
                <p>{result.guardrail.bannerMessage}</p>
              </div>
            </section>
          )}

          {/* Overview Metrics Card */}
          <section
            aria-label="本餐营养结构总览"
            className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-xs"
          >
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-[var(--bg-subtle)] px-2.5 py-0.5 text-xs font-medium text-[var(--color-primary)]">
                    {result.meta.mode === 'live_llm'
                      ? `Live Agent · ${result.meta.model}`
                      : '本地营养库演示模式'}
                  </span>
                  <span className="text-xs text-[var(--text-secondary)] tabular-nums">
                    营养库命中 {result.meta.dbMatchedCount}/{result.meta.totalItemsCount} 项 · 耗时{' '}
                    {result.meta.latencyMs}ms
                  </span>
                </div>
                <h3 className="mt-2 text-lg font-bold text-[var(--text-primary)]">{result.mealTitle}</h3>
                <p className="text-xs text-[var(--text-secondary)] tabular-nums mt-0.5">
                  占全天目标热量（{result.targets.targetKcal} kcal）的{' '}
                  <strong className="text-[var(--text-primary)]">{result.mealShareOfTargetPct}%</strong>
                </p>
              </div>

              <div className="flex items-center gap-3">
                <div className="text-right">
                  <div className="text-xs text-[var(--text-secondary)]">膳食均衡评分</div>
                  <div className="text-2xl font-bold text-[var(--color-primary)] tabular-nums">
                    {result.nutritionScore}
                    <span className="text-xs font-normal text-[var(--text-secondary)]"> / 100</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleLogMeal()}
                  disabled={loggedDone || loggingMeal}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                    loggedDone
                      ? 'bg-emerald-100 text-[var(--color-primary)]'
                      : 'border border-[var(--color-primary)] text-[var(--color-primary)] hover:bg-emerald-50 disabled:opacity-60'
                  }`}
                >
                  <BookmarkCheck className="h-4 w-4" />
                  <span>
                    {loggedDone ? '已记入今日打卡' : loggingMeal ? '保存中...' : '记入今日打卡'}
                  </span>
                </button>
              </div>
            </div>

            {/* Macro KPI Grid */}
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
              <div className="rounded-xl bg-[var(--bg-canvas)] p-3 border border-[var(--border-subtle)]">
                <div className="text-xs text-[var(--text-secondary)]">总热量</div>
                <div className="mt-1 text-xl font-bold tabular-nums text-[var(--text-primary)]">
                  {result.summary.totalKcal}
                  <span className="ml-1 text-xs font-normal text-[var(--text-secondary)]">kcal</span>
                </div>
              </div>
              <div className="rounded-xl bg-emerald-50/70 p-3 border border-emerald-200/70">
                <div className="text-xs text-emerald-800">蛋白质 ({result.summary.proteinPct}%)</div>
                <div className="mt-1 text-xl font-bold tabular-nums text-emerald-900">
                  {result.summary.proteinG}
                  <span className="ml-1 text-xs font-normal">g</span>
                </div>
              </div>
              <div className="rounded-xl bg-amber-50/70 p-3 border border-amber-200/70">
                <div className="text-xs text-amber-800">碳水 ({result.summary.carbsPct}%)</div>
                <div className="mt-1 text-xl font-bold tabular-nums text-amber-900">
                  {result.summary.carbsG}
                  <span className="ml-1 text-xs font-normal">g</span>
                </div>
              </div>
              <div className="rounded-xl bg-sky-50/70 p-3 border border-sky-200/70">
                <div className="text-xs text-sky-800">脂肪 ({result.summary.fatPct}%)</div>
                <div className="mt-1 text-xl font-bold tabular-nums text-sky-900">
                  {result.summary.fatG}
                  <span className="ml-1 text-xs font-normal">g</span>
                </div>
              </div>
              <div className="col-span-2 sm:col-span-1 rounded-xl bg-[var(--bg-canvas)] p-3 border border-[var(--border-subtle)]">
                <div className="text-xs text-[var(--text-secondary)]">纤维 / 钠</div>
                <div className="mt-1 text-sm font-bold tabular-nums text-[var(--text-primary)]">
                  {result.summary.fiberG}g ·{' '}
                  <span className={result.summary.sodiumMg > 1200 ? 'text-amber-700' : ''}>
                    {result.summary.sodiumMg}mg
                  </span>
                </div>
              </div>
            </div>

            {/* Stacked Macro Energy Bar */}
            <div className="mt-3">
              <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                <div
                  style={{ width: `${result.summary.proteinPct}%` }}
                  className="bg-emerald-600 transition-all"
                  title={`蛋白质 ${result.summary.proteinPct}%`}
                />
                <div
                  style={{ width: `${result.summary.carbsPct}%` }}
                  className="bg-amber-500 transition-all"
                  title={`碳水 ${result.summary.carbsPct}%`}
                />
                <div
                  style={{ width: `${result.summary.fatPct}%` }}
                  className="bg-sky-500 transition-all"
                  title={`脂肪 ${result.summary.fatPct}%`}
                />
              </div>
            </div>

            {/* Itemized Table */}
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] text-[var(--text-secondary)]">
                    <th className="py-2 pr-3 font-medium">拆解食物</th>
                    <th className="py-2 px-2 font-medium">估算份量</th>
                    <th className="py-2 px-2 font-medium text-right">热量</th>
                    <th className="py-2 px-2 font-medium text-right">蛋白/碳水/脂肪</th>
                    <th className="py-2 pl-2 font-medium">依据</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]/70">
                  {result.items.map((item, idx) => (
                    <tr key={`${item.name}-${idx}`}>
                      <td className="py-2.5 pr-3">
                        <div className="font-medium text-[var(--text-primary)]">{item.name}</div>
                        {item.note && (
                          <div className="mt-0.5 text-[11px] text-amber-700">{item.note}</div>
                        )}
                      </td>
                      <td className="py-2.5 px-2 text-[var(--text-secondary)]">
                        {item.estimatedPortion}
                      </td>
                      <td className="py-2.5 px-2 text-right font-semibold tabular-nums">
                        {item.kcal} kcal
                      </td>
                      <td className="py-2.5 px-2 text-right tabular-nums text-[var(--text-secondary)]">
                        {item.proteinG} / {item.carbsG} / {item.fatG}g
                      </td>
                      <td className="py-2.5 pl-2">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${
                            item.source === 'nutrition_db'
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          <Database className="h-3 w-3" />
                          {item.source === 'nutrition_db' ? '营养库锚定' : 'AI 估算'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Insights & Actionable Suggestions */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-3">
              <h4 className="text-sm font-semibold">营养点评与风险排查</h4>
              <div className="space-y-2">
                {result.highlights.map((h, i) => (
                  <div
                    key={i}
                    className="flex items-start gap-2 text-xs text-emerald-900 bg-emerald-50/70 rounded-xl p-2.5"
                  >
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 mt-0.5" />
                    <span>{h}</span>
                  </div>
                ))}
                {result.risks.map((r, i) => (
                  <div
                    key={i}
                    className="flex items-start gap-2 text-xs text-amber-950 bg-amber-50/80 rounded-xl p-2.5"
                  >
                    <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
                    <span>{r}</span>
                  </div>
                ))}
              </div>

              <div className="pt-1 space-y-2">
                <div className="text-xs font-semibold text-[var(--text-secondary)]">可执行微调动作</div>
                {result.recommendations.map((rec, i) => (
                  <div
                    key={i}
                    className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5 text-xs"
                  >
                    <div className="font-semibold text-[var(--text-primary)]">{rec.title}</div>
                    <p className="mt-0.5 text-[var(--text-secondary)] leading-relaxed">
                      {rec.description}
                    </p>
                  </div>
                ))}
              </div>
            </section>

            {/* Next Meal Combo Card */}
            <section className="rounded-2xl border border-emerald-200 bg-emerald-50/40 p-4 flex flex-col justify-between space-y-4">
              <div>
                <div className="flex items-center justify-between">
                  <span className="rounded-full bg-[var(--color-primary)] px-2.5 py-0.5 text-[11px] font-semibold text-white">
                    下一顿纠偏配餐建议
                  </span>
                  <span className="text-xs text-[var(--text-secondary)]">
                    {result.nextMealSuggestion.scenario}
                  </span>
                </div>
                <h4 className="mt-2.5 text-base font-bold text-[var(--text-primary)]">
                  {result.nextMealSuggestion.title}
                </h4>
                <div className="mt-1 text-xs font-medium text-[var(--color-primary)] tabular-nums">
                  约 {result.nextMealSuggestion.estimatedKcal} kcal · 蛋白质{' '}
                  {result.nextMealSuggestion.proteinG}g
                </div>
                <ul className="mt-3 space-y-1.5">
                  {result.nextMealSuggestion.dishes.map((dish, i) => (
                    <li
                      key={i}
                      className="rounded-xl bg-white border border-emerald-200/80 px-3 py-2 text-xs font-medium text-[var(--text-primary)]"
                    >
                      {dish}
                    </li>
                  ))}
                </ul>
                <p className="mt-3 text-xs leading-relaxed text-[var(--text-secondary)]">
                  {result.nextMealSuggestion.reason}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-emerald-200/70">
                <button
                  type="button"
                  onClick={() => void handleCopyNextMeal()}
                  className="inline-flex items-center gap-1 rounded-xl border border-emerald-300 bg-white px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-emerald-50"
                >
                  {copiedNextMeal ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                      <span>已复制搭配</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>复制下顿方案</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={onNavigateToPlan}
                  className="inline-flex items-center gap-1 rounded-xl bg-[var(--color-primary)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[var(--color-primary-hover)]"
                >
                  <span>去场景化配餐 & 打卡</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </section>
          </div>

          {/* Feedback & Agent Trace */}
          <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs font-medium text-[var(--text-primary)]">
                这次营养估算与建议对你有帮助吗？（你的反馈会直接用于产品准确率优化）
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={feedbackSubmitting}
                  onClick={() => void handleSendFeedback(1)}
                  className={`inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                    rating === 1
                      ? 'border-emerald-600 bg-emerald-50 text-emerald-700'
                      : 'border-[var(--border-subtle)] hover:bg-[var(--bg-subtle)]'
                  }`}
                >
                  <ThumbsUp className="h-3.5 w-3.5" />
                  <span>准确实用</span>
                </button>
                <button
                  type="button"
                  disabled={feedbackSubmitting}
                  onClick={() => void handleSendFeedback(-1)}
                  className={`inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                    rating === -1
                      ? 'border-red-500 bg-red-50 text-red-700'
                      : 'border-[var(--border-subtle)] hover:bg-[var(--bg-subtle)]'
                  }`}
                >
                  <ThumbsDown className="h-3.5 w-3.5" />
                  <span>有偏差</span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {FEEDBACK_TAGS.map((tag) => {
                const active = selectedTags.includes(tag);
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => {
                      setSelectedTags((prev) =>
                        prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
                      );
                      if (feedbackSent) setFeedbackDirty(true);
                    }}
                    className={`rounded-full px-2.5 py-1 text-[11px] border transition ${
                      active
                        ? 'border-[var(--color-primary)] bg-emerald-50 text-[var(--color-primary)] font-medium'
                        : 'border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
                    }`}
                  >
                    {tag}
                  </button>
                );
              })}
            </div>

            {rating !== null && (
              <div className="flex gap-2">
                <input
                  type="text"
                  maxLength={500}
                  value={comment}
                  onChange={(e) => {
                    setComment(e.target.value);
                    if (feedbackSent) setFeedbackDirty(true);
                  }}
                  placeholder="补充一句具体反馈（例如：我点的黄焖鸡没吃土豆）..."
                  className="flex-1 rounded-xl border border-[var(--border-subtle)] px-3 py-1.5 text-xs"
                />
                <button
                  type="button"
                  disabled={feedbackSubmitting}
                  onClick={() => void handleSendFeedback(rating)}
                  className="inline-flex items-center gap-1 rounded-xl bg-[var(--text-primary)] px-3 py-1.5 text-xs font-medium text-white disabled:opacity-60"
                >
                  <Send className="h-3 w-3" />
                  <span>
                    {feedbackSubmitting
                      ? '提交中...'
                      : feedbackSent && !feedbackDirty
                        ? '已保存反馈'
                        : feedbackSent
                          ? '更新反馈'
                          : '提交'}
                  </span>
                </button>
              </div>
            )}

            <div className="border-t border-[var(--border-subtle)] pt-2">
              <button
                type="button"
                aria-expanded={traceOpen}
                onClick={() => setTraceOpen((v) => !v)}
                className="flex w-full items-center justify-between text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <span className="inline-flex items-center gap-1.5">
                  <Cpu className="h-3.5 w-3.5 text-[var(--color-primary)]" />
                  <span>Agent 工作流与工具调用透视（{result.agentTrace.length} 步）</span>
                </span>
                {traceOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
              </button>

              {traceOpen && (
                <ol className="mt-3 space-y-2">
                  {result.agentTrace.map((t) => (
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
          </section>
        </div>
      )}
    </div>
  );
}
