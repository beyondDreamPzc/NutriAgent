import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Check,
  Database,
  Download,
  RefreshCw,
  ShieldCheck,
  ThumbsUp,
  Users,
} from 'lucide-react';
import { fetchAnalytics, fetchAnalyticsExportMarkdown, getLocalDateString } from '../lib/api';
import { copyTextSafely, downloadTextFile } from '../lib/clipboard';
import type { AnalyticsSummary } from '../types';

function formatLocalTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso.slice(0, 16).replace('T', ' ');
  return date.toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function AnalyticsDashboard() {
  const [data, setData] = useState<AnalyticsSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exportStatus, setExportStatus] = useState<'idle' | 'copied_and_saved' | 'saved_only'>('idle');
  const [reportPreview, setReportPreview] = useState<string | null>(null);

  const statusTimerRef = useRef<number | null>(null);

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAnalytics(signal);
      setData(res);
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      setError(err instanceof Error ? err.message : '加载产品数据失败，请检查后端服务状态');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => {
      controller.abort();
      if (statusTimerRef.current) window.clearTimeout(statusTimerRef.current);
    };
  }, [load]);

  async function exportMetricsReport() {
    if (!data) return;
    setError(null);
    try {
      const md = await fetchAnalyticsExportMarkdown();
      const today = getLocalDateString();
      downloadTextFile(`nutri-agent-report-${today}.md`, md);

      const copied = await copyTextSafely(md);
      setReportPreview(md);
      setExportStatus(copied ? 'copied_and_saved' : 'saved_only');
      if (statusTimerRef.current) window.clearTimeout(statusTimerRef.current);
      statusTimerRef.current = window.setTimeout(() => setExportStatus('idle'), 2800);
    } catch (err) {
      setError(err instanceof Error ? err.message : '导出运行日报失败');
    }
  }

  if (loading && !data) {
    return (
      <section aria-busy="true" className="rounded-2xl border border-[var(--border-subtle)] bg-white p-6">
        <div className="h-5 w-48 animate-pulse rounded bg-[var(--bg-subtle)]" />
        <div className="mt-4 h-32 animate-pulse rounded-xl bg-[var(--bg-subtle)]" />
      </section>
    );
  }

  if (error && !data) {
    return (
      <section
        role="alert"
        className="rounded-2xl border border-red-200 bg-red-50 p-6 text-center space-y-3"
      >
        <AlertTriangle className="mx-auto h-6 w-6 text-red-600" />
        <div className="text-sm font-semibold text-red-900">运营数据加载失败</div>
        <p className="text-xs text-red-700">{error}</p>
        <button
          type="button"
          onClick={() => void load()}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--color-primary)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--color-primary-hover)]"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          <span>重新加载</span>
        </button>
      </section>
    );
  }

  if (!data) return null;

  const maxCalls = Math.max(1, ...data.dailySeries.map((d) => d.calls));

  return (
    <div className="space-y-5">
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <BarChart3 className="h-4 w-4 text-[var(--color-primary)]" />
              <h2 className="text-base font-semibold">运营与产品数据看板</h2>
            </div>
            <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
              实时统计服务端 SQLite 埋点数据，持续监控用户使用量、营养库锚定率与安全护栏表现（累计打卡{' '}
              <strong className="tabular-nums text-[var(--text-primary)]">{data.totalDailyLogs}</strong> 次）。
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={loading}
              onClick={() => void load()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs font-medium hover:bg-[var(--bg-subtle)] disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>刷新</span>
            </button>
            <button
              type="button"
              onClick={() => void exportMetricsReport()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--color-primary)] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[var(--color-primary-hover)]"
            >
              {exportStatus !== 'idle' ? (
                <Check className="h-3.5 w-3.5" />
              ) : (
                <Download className="h-3.5 w-3.5" />
              )}
              <span>
                {exportStatus === 'copied_and_saved'
                  ? '已下载并复制日报'
                  : exportStatus === 'saved_only'
                    ? '已导出 .md 日报'
                    : '导出运行数据日报'}
              </span>
            </button>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
          >
            {error}
          </div>
        )}

        {reportPreview && (
          <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50/50 p-3">
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <span className="text-xs font-semibold text-[var(--color-primary)]">
                Markdown 运行日报预览（已生成文件，可直接全选复制）
              </span>
              <button
                type="button"
                onClick={() => setReportPreview(null)}
                className="text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                收起
              </button>
            </div>
            <textarea
              readOnly
              rows={6}
              value={reportPreview}
              onFocus={(e) => e.target.select()}
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-white p-2 font-mono text-[11px] leading-relaxed text-[var(--text-primary)]"
            />
          </div>
        )}

        {/* KPI Cards */}
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
            <div className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
              <Users className="h-3.5 w-3.5" />
              <span>独立访客</span>
            </div>
            <div className="mt-1 text-xl font-bold tabular-nums">{data.uniqueSessions}</div>
          </div>

          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
            <div className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
              <Activity className="h-3.5 w-3.5" />
              <span>膳食分析 / 配餐</span>
            </div>
            <div className="mt-1 text-xl font-bold tabular-nums">
              {data.totalAnalyses}{' '}
              <span className="text-xs font-normal text-[var(--text-secondary)]">/ {data.totalPlans}</span>
            </div>
          </div>

          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
            <div className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
              <Database className="h-3.5 w-3.5 text-emerald-600" />
              <span>营养库锚定率</span>
            </div>
            <div className="mt-1 text-xl font-bold tabular-nums text-[var(--color-primary)]">
              {data.dbGroundingRatePct}%
            </div>
          </div>

          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
            <div className="text-xs text-[var(--text-secondary)]">平均响应耗时</div>
            <div className="mt-1 text-xl font-bold tabular-nums">
              {data.avgLatencyMs}
              <span className="ml-0.5 text-xs font-normal text-[var(--text-secondary)]">ms</span>
            </div>
          </div>

          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
            <div className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
              <ShieldCheck className="h-3.5 w-3.5 text-amber-600" />
              <span>护栏触发率</span>
            </div>
            <div className="mt-1 text-xl font-bold tabular-nums">
              {data.guardrailTriggerRatePct}%
              <span className="ml-1 text-xs font-normal text-[var(--text-secondary)]">
                ({data.guardrailTriggers}次)
              </span>
            </div>
          </div>

          <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3">
            <div className="flex items-center gap-1.5 text-xs text-emerald-800">
              <ThumbsUp className="h-3.5 w-3.5" />
              <span>用户好评率</span>
            </div>
            <div className="mt-1 text-xl font-bold tabular-nums text-emerald-900">
              {data.satisfactionRatePct !== null ? `${data.satisfactionRatePct}%` : '暂无'}
            </div>
          </div>
        </div>
      </section>

      {/* Trend & Tags */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
          <h3 className="text-sm font-semibold">近 7 天活跃与调用趋势</h3>
          {data.dailySeries.length === 0 ? (
            <p className="mt-4 text-xs text-[var(--text-secondary)]">暂无调用数据，先去分析一餐吧。</p>
          ) : (
            <div className="mt-4 space-y-2.5">
              {data.dailySeries.map((d) => (
                <div key={d.day} className="flex items-center gap-3 text-xs">
                  <span className="w-20 shrink-0 tabular-nums text-[var(--text-secondary)]">{d.day}</span>
                  <div className="flex-1 h-3 rounded-full bg-[var(--bg-subtle)] overflow-hidden">
                    <div
                      style={{ width: `${Math.max(8, Math.round((d.calls / maxCalls) * 100))}%` }}
                      className="h-full rounded-full bg-[var(--color-primary)]"
                    />
                  </div>
                  <span className="w-28 shrink-0 text-right tabular-nums text-[var(--text-primary)]">
                    {d.calls} 次 / {d.users} 人
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
          <h3 className="text-sm font-semibold">用户反馈标签分布（迭代依据）</h3>
          {data.topFeedbackTags.length === 0 ? (
            <p className="mt-4 text-xs text-[var(--text-secondary)]">
              暂无用户反馈标签。邀请朋友试用后点击结果页的 👍/👎 即可收集真实口碑。
            </p>
          ) : (
            <div className="mt-3 flex flex-wrap gap-2">
              {data.topFeedbackTags.map((item) => (
                <span
                  key={item.tag}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-1 text-xs"
                >
                  <span>{item.tag}</span>
                  <strong className="tabular-nums text-[var(--color-primary)]">{item.count}</strong>
                </span>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Recent Feedback & Recent Analyses */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
          <h3 className="text-sm font-semibold mb-3">最新用户原声反馈</h3>
          {data.recentFeedback.length === 0 ? (
            <p className="text-xs text-[var(--text-secondary)]">暂无评价记录。</p>
          ) : (
            <ul className="space-y-2 text-xs">
              {data.recentFeedback.map((fb) => (
                <li
                  key={fb.id}
                  className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-[var(--text-primary)]">
                      {fb.rating === 1 ? '👍 好评' : '👎 待改进'} · {fb.mealTitle || '膳食分析'}
                    </span>
                    <span className="text-[11px] text-[var(--text-secondary)] tabular-nums">
                      {formatLocalTimestamp(fb.createdAt)}
                    </span>
                  </div>
                  {fb.tags.length > 0 && (
                    <div className="mt-1 text-[11px] text-[var(--color-primary)]">
                      标签：{fb.tags.join('、')}
                    </div>
                  )}
                  {fb.comment && <p className="mt-1 text-[var(--text-secondary)]">{fb.comment}</p>}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
          <h3 className="text-sm font-semibold mb-3">最近分析样本记录</h3>
          {data.recentAnalyses.length === 0 ? (
            <p className="text-xs text-[var(--text-secondary)]">暂无分析记录。</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] text-[var(--text-secondary)]">
                    <th className="py-1.5 pr-2 font-medium">菜品</th>
                    <th className="py-1.5 px-2 font-medium text-right">热量</th>
                    <th className="py-1.5 px-2 font-medium text-right">评分</th>
                    <th className="py-1.5 pl-2 font-medium">模式</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]/70">
                  {data.recentAnalyses.map((a) => (
                    <tr key={a.id}>
                      <td className="py-2 pr-2 font-medium">{a.mealTitle}</td>
                      <td className="py-2 px-2 text-right tabular-nums">{a.totalKcal} kcal</td>
                      <td className="py-2 px-2 text-right tabular-nums text-[var(--color-primary)]">
                        {a.nutritionScore}
                      </td>
                      <td className="py-2 pl-2 text-[11px] text-[var(--text-secondary)]">
                        {a.mode === 'live_llm' ? 'Live' : 'Demo'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
