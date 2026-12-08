import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { DailyLogItem, FeedbackPayload, MealAnalysisResponse } from './types.js';
import { formatLocalDate } from './validation.js';

const rawDbPath = process.env.DB_PATH || './data/nutri_agent.db';
const dbPath = resolve(process.cwd(), rawDbPath);
mkdirSync(dirname(dbPath), { recursive: true });

const db = new DatabaseSync(dbPath);
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA busy_timeout = 5000;
  PRAGMA synchronous = NORMAL;
`);

db.exec(`
  CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL,
    event_type TEXT NOT NULL,
    endpoint TEXT NOT NULL,
    provider TEXT,
    model TEXT,
    mode TEXT,
    latency_ms INTEGER DEFAULT 0,
    db_matched_count INTEGER DEFAULT 0,
    total_items_count INTEGER DEFAULT 0,
    guardrail_triggered INTEGER DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS analyses (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    input_text TEXT NOT NULL,
    has_image INTEGER DEFAULT 0,
    goal TEXT NOT NULL,
    meal_title TEXT NOT NULL,
    total_kcal INTEGER NOT NULL,
    protein_g REAL NOT NULL,
    carbs_g REAL NOT NULL,
    fat_g REAL NOT NULL,
    nutrition_score INTEGER NOT NULL,
    guardrail_flags TEXT NOT NULL,
    mode TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS feedback (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    analysis_id TEXT NOT NULL,
    session_id TEXT NOT NULL,
    rating INTEGER NOT NULL,
    tags_json TEXT NOT NULL,
    comment TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS daily_logs (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    log_date TEXT NOT NULL,
    meal_type TEXT NOT NULL,
    summary TEXT NOT NULL,
    total_kcal INTEGER NOT NULL,
    protein_g REAL NOT NULL,
    carbs_g REAL NOT NULL,
    fat_g REAL NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_events_session ON events(session_id);
  CREATE INDEX IF NOT EXISTS idx_events_type_created ON events(event_type, created_at);
  CREATE INDEX IF NOT EXISTS idx_analyses_created ON analyses(created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_feedback_analysis_session ON feedback(analysis_id, session_id);
  CREATE INDEX IF NOT EXISTS idx_daily_logs_session_date ON daily_logs(session_id, log_date);
`);

export function recordEvent(params: {
  sessionId: string;
  eventType: 'analyze_meal' | 'generate_plan' | 'feedback' | 'daily_log';
  endpoint: string;
  provider?: string;
  model?: string;
  mode?: string;
  latencyMs?: number;
  dbMatchedCount?: number;
  totalItemsCount?: number;
  guardrailTriggered?: boolean;
}) {
  const stmt = db.prepare(`
    INSERT INTO events (
      session_id, event_type, endpoint, provider, model, mode,
      latency_ms, db_matched_count, total_items_count, guardrail_triggered, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  stmt.run(
    params.sessionId,
    params.eventType,
    params.endpoint,
    params.provider ?? null,
    params.model ?? null,
    params.mode ?? null,
    params.latencyMs ?? 0,
    params.dbMatchedCount ?? 0,
    params.totalItemsCount ?? 0,
    params.guardrailTriggered ? 1 : 0,
    new Date().toISOString()
  );
}

export function saveAnalysis(params: {
  sessionId: string;
  inputText: string;
  hasImage: boolean;
  goal: string;
  response: MealAnalysisResponse;
}) {
  const stmt = db.prepare(`
    INSERT OR REPLACE INTO analyses (
      id, session_id, input_text, has_image, goal, meal_title,
      total_kcal, protein_g, carbs_g, fat_g, nutrition_score,
      guardrail_flags, mode, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  stmt.run(
    params.response.analysisId,
    params.sessionId,
    params.inputText,
    params.hasImage ? 1 : 0,
    params.goal,
    params.response.mealTitle,
    params.response.summary.totalKcal,
    params.response.summary.proteinG,
    params.response.summary.carbsG,
    params.response.summary.fatG,
    params.response.nutritionScore,
    JSON.stringify(params.response.guardrail.flags),
    params.response.meta.mode,
    new Date().toISOString()
  );
}

export function saveFeedback(payload: FeedbackPayload): { created: boolean } {
  const existing = db
    .prepare(
      `SELECT id FROM feedback WHERE analysis_id = ? AND session_id = ? ORDER BY id DESC LIMIT 1`
    )
    .get(payload.analysisId, payload.sessionId) as { id: number } | undefined;

  const tagsJson = JSON.stringify(payload.tags || []);
  const comment = payload.comment?.trim().slice(0, 500) || '';
  const now = new Date().toISOString();

  if (existing) {
    db.prepare(
      `UPDATE feedback SET rating = ?, tags_json = ?, comment = ?, created_at = ? WHERE id = ?`
    ).run(payload.rating, tagsJson, comment, now, existing.id);
    return { created: false };
  }

  db.prepare(
    `INSERT INTO feedback (analysis_id, session_id, rating, tags_json, comment, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(payload.analysisId, payload.sessionId, payload.rating, tagsJson, comment, now);
  return { created: true };
}

export function saveDailyLog(item: DailyLogItem) {
  const stmt = db.prepare(`
    INSERT INTO daily_logs (
      id, session_id, log_date, meal_type, summary,
      total_kcal, protein_g, carbs_g, fat_g, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  stmt.run(
    item.id,
    item.sessionId,
    item.logDate,
    item.mealType,
    item.summary,
    item.totalKcal,
    item.proteinG,
    item.carbsG,
    item.fatG,
    item.createdAt
  );
}

export function getDailyLogs(sessionId: string, logDate?: string): DailyLogItem[] {
  const targetDate = logDate || formatLocalDate();
  const stmt = db.prepare(`
    SELECT id, session_id as sessionId, log_date as logDate, meal_type as mealType,
           summary, total_kcal as totalKcal, protein_g as proteinG, carbs_g as carbsG,
           fat_g as fatG, created_at as createdAt
    FROM daily_logs
    WHERE session_id = ? AND log_date = ?
    ORDER BY created_at DESC
  `);
  return stmt.all(sessionId, targetDate) as unknown as DailyLogItem[];
}

export function deleteDailyLog(id: string, sessionId: string) {
  const stmt = db.prepare(`DELETE FROM daily_logs WHERE id = ? AND session_id = ?`);
  stmt.run(id, sessionId);
}

export function closeDb() {
  db.close();
}

export function getAnalyticsSummary() {
  const countsRow = db
    .prepare(
      `SELECT
         COUNT(DISTINCT session_id) as uniqueSessions,
         SUM(CASE WHEN event_type = 'analyze_meal' THEN 1 ELSE 0 END) as totalAnalyses,
         SUM(CASE WHEN event_type = 'generate_plan' THEN 1 ELSE 0 END) as totalPlans,
         ROUND(AVG(CASE WHEN event_type IN ('analyze_meal', 'generate_plan') AND latency_ms > 0 THEN latency_ms END)) as avgLatencyMs,
         SUM(CASE WHEN event_type = 'analyze_meal' THEN db_matched_count ELSE 0 END) as totalDbMatched,
         SUM(CASE WHEN event_type = 'analyze_meal' THEN total_items_count ELSE 0 END) as totalItemsAnalyzed,
         SUM(CASE WHEN guardrail_triggered = 1 THEN 1 ELSE 0 END) as guardrailTriggers
       FROM events`
    )
    .get() as Record<string, number | null>;

  const logsCountRow = db
    .prepare(`SELECT COUNT(*) as totalDailyLogs FROM daily_logs`)
    .get() as { totalDailyLogs: number };

  const feedbackAgg = db
    .prepare(
      `SELECT
         COUNT(*) as totalFeedback,
         SUM(CASE WHEN rating = 1 THEN 1 ELSE 0 END) as thumbsUp,
         SUM(CASE WHEN rating = -1 THEN 1 ELSE 0 END) as thumbsDown
       FROM feedback`
    )
    .get() as Record<string, number | null>;

  const rawFeedbackRows = db
    .prepare(
      `SELECT f.id, f.analysis_id as analysisId, f.rating, f.tags_json as tagsJson,
              f.comment, f.created_at as createdAt, a.meal_title as mealTitle, a.input_text as inputText
       FROM feedback f
       LEFT JOIN analyses a ON f.analysis_id = a.id
       ORDER BY f.id DESC
       LIMIT 15`
    )
    .all() as Array<{
    id: number;
    analysisId: string;
    rating: number;
    tagsJson: string;
    comment: string;
    createdAt: string;
    mealTitle: string | null;
    inputText: string | null;
  }>;

  const tagCounts = new Map<string, number>();
  const allFeedbackTags = db
    .prepare(`SELECT tags_json as tagsJson FROM feedback`)
    .all() as Array<{ tagsJson: string }>;
  for (const row of allFeedbackTags) {
    try {
      const parsed = JSON.parse(row.tagsJson) as string[];
      for (const t of parsed) {
        tagCounts.set(t, (tagCounts.get(t) ?? 0) + 1);
      }
    } catch {
      // ignore malformed tag JSON
    }
  }

  const topFeedbackTags = Array.from(tagCounts.entries())
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 8);

  const recentAnalyses = db
    .prepare(
      `SELECT id, goal, meal_title as mealTitle, input_text as inputText,
              total_kcal as totalKcal, nutrition_score as nutritionScore,
              mode, created_at as createdAt
       FROM analyses
       ORDER BY created_at DESC
       LIMIT 12`
    )
    .all() as Array<{
    id: string;
    goal: string;
    mealTitle: string;
    inputText: string;
    totalKcal: number;
    nutritionScore: number;
    mode: string;
    createdAt: string;
  }>;

  const dailySeries = db
    .prepare(
      `SELECT substr(created_at, 1, 10) as day,
              COUNT(DISTINCT session_id) as users,
              SUM(CASE WHEN event_type IN ('analyze_meal', 'generate_plan') THEN 1 ELSE 0 END) as calls
       FROM events
       GROUP BY substr(created_at, 1, 10)
       ORDER BY day DESC
       LIMIT 7`
    )
    .all()
    .reverse() as Array<{ day: string; users: number; calls: number }>;

  const totalAnalyses = Number(countsRow?.totalAnalyses ?? 0);
  const totalPlans = Number(countsRow?.totalPlans ?? 0);
  const totalRequests = totalAnalyses + totalPlans;
  const totalDbMatched = Number(countsRow?.totalDbMatched ?? 0);
  const totalItemsAnalyzed = Number(countsRow?.totalItemsAnalyzed ?? 0);
  const guardrailTriggers = Number(countsRow?.guardrailTriggers ?? 0);
  const totalFeedback = Number(feedbackAgg?.totalFeedback ?? 0);
  const thumbsUp = Number(feedbackAgg?.thumbsUp ?? 0);
  const thumbsDown = Number(feedbackAgg?.thumbsDown ?? 0);

  return {
    uniqueSessions: Number(countsRow?.uniqueSessions ?? 0),
    totalAnalyses,
    totalPlans,
    totalDailyLogs: Number(logsCountRow?.totalDailyLogs ?? 0),
    avgLatencyMs: Number(countsRow?.avgLatencyMs ?? 0),
    dbGroundingRatePct:
      totalItemsAnalyzed > 0 ? Math.round((totalDbMatched / totalItemsAnalyzed) * 100) : 0,
    guardrailTriggers,
    guardrailTriggerRatePct:
      totalRequests > 0 ? Math.round((guardrailTriggers / totalRequests) * 100) : 0,
    totalFeedback,
    thumbsUp,
    thumbsDown,
    satisfactionRatePct:
      totalFeedback > 0 ? Math.round((thumbsUp / totalFeedback) * 100) : null,
    topFeedbackTags,
    dailySeries,
    recentFeedback: rawFeedbackRows.map((row) => ({
      ...row,
      tags: (() => {
        try {
          return JSON.parse(row.tagsJson) as string[];
        } catch {
          return [];
        }
      })(),
    })),
    recentAnalyses,
  };
}
