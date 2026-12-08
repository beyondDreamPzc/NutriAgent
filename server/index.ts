import 'dotenv/config';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import { analyzeMealWithAgent, generateMealPlanWithAgent } from './agentOrchestrator.js';
import {
  closeDb,
  deleteDailyLog,
  getAnalyticsSummary,
  getDailyLogs,
  recordEvent,
  saveDailyLog,
  saveFeedback,
} from './db.js';
import { resolveLlmConfig } from './llmClient.js';
import { calculateUserTargets, FOOD_DB } from './nutritionEngine.js';
import type { FeedbackPayload } from './types.js';
import {
  formatLocalDate,
  sanitizeImageDataUrl,
  sanitizeLogDate,
  sanitizeMealType,
  sanitizeScenario,
  sanitizeSessionId,
  sanitizeUserProfile,
  toFiniteNumber,
} from './validation.js';

const app = express();
const port = Number(process.env.PORT || 3001);

// Basic security headers
app.disable('x-powered-by');
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

app.use(cors());
app.use(express.json({ limit: '6mb' }));

// Lightweight in-memory sliding-window rate limiter for AI endpoints
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX = Math.max(5, Number(process.env.RATE_LIMIT_MAX || 30));
const ipHits = new Map<string, number[]>();

function aiRateLimiter(req: Request, res: Response, next: NextFunction) {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const cutoff = now - RATE_LIMIT_WINDOW_MS;
  const recent = (ipHits.get(ip) || []).filter((ts) => ts > cutoff);

  if (recent.length >= RATE_LIMIT_MAX) {
    res.status(429).json({
      error: '请求过于频繁，请稍后再试（每分钟最多调用 30 次智能分析/配餐）',
    });
    return;
  }

  recent.push(now);
  ipHits.set(ip, recent);

  // Periodically prune stale IP entries to prevent unbounded memory growth
  if (ipHits.size > 1000) {
    for (const [key, timestamps] of ipHits.entries()) {
      if (timestamps.every((ts) => ts <= cutoff)) {
        ipHits.delete(key);
      }
    }
  }

  next();
}

app.get('/api/health', (_req, res) => {
  const llm = resolveLlmConfig();
  res.json({
    ok: true,
    service: 'nutri-agent',
    llmMode: llm.provider === 'demo' ? 'demo_fallback' : 'live_llm',
    provider: llm.provider,
    model: llm.model,
    visionSupported: llm.visionSupported,
    allowClientKeyOverride: process.env.ALLOW_CLIENT_KEY_OVERRIDE !== 'false',
    foodDbCount: FOOD_DB.length,
  });
});

app.post('/api/targets', (req, res) => {
  const profile = sanitizeUserProfile(req.body?.profile);
  if (!profile) {
    res.status(400).json({ error: '缺少或无效的个人档案 profile 参数' });
    return;
  }
  const targets = calculateUserTargets(profile);
  res.json({ targets });
});

app.post('/api/analyze', aiRateLimiter, async (req, res) => {
  try {
    const { sessionId, inputText, mealTypeHint, imageDataUrl, profile: rawProfile, llmOverride } =
      req.body || {};

    const profile = sanitizeUserProfile(rawProfile);
    if (!profile) {
      res.status(400).json({ error: '请先填写基础身体目标信息' });
      return;
    }

    const cleanInput = typeof inputText === 'string' ? inputText.trim().slice(0, 1200) : '';
    let cleanImage: string | undefined;
    try {
      cleanImage = sanitizeImageDataUrl(imageDataUrl);
    } catch (imgErr) {
      res.status(400).json({
        error: imgErr instanceof Error ? imgErr.message : '图片格式无效',
      });
      return;
    }

    if (!cleanInput && !cleanImage) {
      res.status(400).json({ error: '请输入本餐吃了什么，或上传一张餐食照片' });
      return;
    }

    const result = await analyzeMealWithAgent({
      sessionId: sanitizeSessionId(sessionId) || `guest-${randomUUID().slice(0, 8)}`,
      inputText: cleanInput,
      mealTypeHint: sanitizeMealType(mealTypeHint),
      imageDataUrl: cleanImage,
      profile,
      llmOverride,
    });

    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : '分析服务暂时异常，请稍后重试';
    const isClientValidation =
      message.includes('Base URL') || message.includes('出于安全限制');
    if (!isClientValidation) {
      console.error('Analyze error:', error);
    }
    res.status(isClientValidation ? 400 : 500).json({ error: message });
  }
});

app.post('/api/plan', aiRateLimiter, async (req, res) => {
  try {
    const body = req.body || {};
    const profile = sanitizeUserProfile(body.profile);
    const scenario = sanitizeScenario(body.scenario);

    if (!profile || !scenario) {
      res.status(400).json({ error: '缺少或无效的 profile / 就餐场景 scenario 参数' });
      return;
    }

    const result = await generateMealPlanWithAgent({
      sessionId: sanitizeSessionId(body.sessionId) || `guest-${randomUUID().slice(0, 8)}`,
      profile,
      scenario,
      budgetYuan:
        body.budgetYuan !== undefined
          ? Math.round(toFiniteNumber(body.budgetYuan, 35, 5, 1000))
          : undefined,
      remainingKcal:
        body.remainingKcal !== undefined
          ? Math.round(toFiniteNumber(body.remainingKcal, 0, 0, 5000))
          : undefined,
      remainingProteinG:
        body.remainingProteinG !== undefined
          ? Math.round(toFiniteNumber(body.remainingProteinG, 0, 0, 400))
          : undefined,
      note: typeof body.note === 'string' ? body.note.trim().slice(0, 400) : undefined,
      llmOverride: body.llmOverride,
    });
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : '配餐生成暂时异常，请稍后重试';
    const isClientValidation =
      message.includes('Base URL') || message.includes('出于安全限制');
    if (!isClientValidation) {
      console.error('Plan error:', error);
    }
    res.status(isClientValidation ? 400 : 500).json({ error: message });
  }
});

app.post('/api/feedback', (req, res) => {
  const raw = req.body || {};
  const sessionId = sanitizeSessionId(raw.sessionId);
  const analysisId =
    typeof raw.analysisId === 'string' ? raw.analysisId.trim().slice(0, 80) : '';
  const rating = raw.rating;

  if (!analysisId || !sessionId || (rating !== 1 && rating !== -1)) {
    res.status(400).json({ error: '无效的反馈参数' });
    return;
  }

  const tags = Array.isArray(raw.tags)
    ? raw.tags
        .filter((t: unknown): t is string => typeof t === 'string' && t.trim().length > 0)
        .map((t: string) => t.trim().slice(0, 30))
        .slice(0, 10)
    : [];

  const payload: FeedbackPayload = {
    analysisId,
    sessionId,
    rating,
    tags,
    comment: typeof raw.comment === 'string' ? raw.comment.trim().slice(0, 500) : '',
  };

  const { created } = saveFeedback(payload);
  if (created) {
    recordEvent({
      sessionId: payload.sessionId,
      eventType: 'feedback',
      endpoint: '/api/feedback',
    });
  }
  res.json({ ok: true, updated: !created });
});

app.get('/api/logs', (req, res) => {
  const sessionId = sanitizeSessionId(req.query.sessionId);
  const logDate = req.query.logDate ? sanitizeLogDate(req.query.logDate) : undefined;
  if (!sessionId) {
    res.status(400).json({ error: '缺少有效的 sessionId' });
    return;
  }
  const logs = getDailyLogs(sessionId, logDate);
  res.json({ logs });
});

app.post('/api/logs', (req, res) => {
  const { sessionId: rawSessionId, logDate, mealType, summary, totalKcal, proteinG, carbsG, fatG } =
    req.body || {};
  const sessionId = sanitizeSessionId(rawSessionId);
  const cleanSummary = typeof summary === 'string' ? summary.trim().slice(0, 200) : '';

  if (!sessionId || !cleanSummary) {
    res.status(400).json({ error: '缺少有效的打卡记录参数' });
    return;
  }

  const item = {
    id: randomUUID(),
    sessionId,
    logDate: sanitizeLogDate(logDate),
    mealType: sanitizeMealType(mealType) || 'lunch',
    summary: cleanSummary,
    totalKcal: Math.round(toFiniteNumber(totalKcal, 0, 0, 10000)),
    proteinG: Math.round(toFiniteNumber(proteinG, 0, 0, 500) * 10) / 10,
    carbsG: Math.round(toFiniteNumber(carbsG, 0, 0, 1000) * 10) / 10,
    fatG: Math.round(toFiniteNumber(fatG, 0, 0, 500) * 10) / 10,
    createdAt: new Date().toISOString(),
  };
  saveDailyLog(item);
  recordEvent({
    sessionId: item.sessionId,
    eventType: 'daily_log',
    endpoint: '/api/logs',
  });
  res.json({ item });
});

app.delete('/api/logs/:id', (req, res) => {
  const sessionId = sanitizeSessionId(req.query.sessionId);
  const id = typeof req.params.id === 'string' ? req.params.id.trim().slice(0, 80) : '';
  if (!sessionId || !id) {
    res.status(400).json({ error: '缺少有效的 sessionId 或记录 id' });
    return;
  }
  deleteDailyLog(id, sessionId);
  res.json({ ok: true });
});

app.get('/api/analytics', (_req, res) => {
  const summary = getAnalyticsSummary();
  res.json(summary);
});

app.get('/api/analytics/export', (_req, res) => {
  const data = getAnalyticsSummary();
  const today = formatLocalDate();
  const md = [
    `# 轻食策 NutriAgent · 运行数据日报 (${today})`,
    `- 独立访客 Sessions: ${data.uniqueSessions}`,
    `- 累计膳食分析次数: ${data.totalAnalyses}`,
    `- 累计智能配餐次数: ${data.totalPlans}`,
    `- 累计每日打卡记录: ${data.totalDailyLogs}`,
    `- 食物营养库锚定率 (Grounding Rate): ${data.dbGroundingRatePct}%`,
    `- 平均端到端响应耗时: ${data.avgLatencyMs} ms`,
    `- 安全边界护栏触发次数 / 触发率: ${data.guardrailTriggers} 次 (${data.guardrailTriggerRatePct}%)`,
    `- 真实用户满意度 (好评率): ${
      data.satisfactionRatePct !== null
        ? `${data.satisfactionRatePct}% (${data.thumbsUp} 赞 / ${data.thumbsDown} 踩)`
        : '暂无评价数据'
    }`,
    data.topFeedbackTags.length
      ? `- 高频反馈标签: ${data.topFeedbackTags.map((t) => `${t.tag}(${t.count})`).join('、')}`
      : '',
  ]
    .filter(Boolean)
    .join('\n');

  res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="nutri-agent-report-${today}.md"`);
  res.send(md);
});

// Return JSON 404 for unknown API routes before SPA catch-all
app.all('/api/*', (_req, res) => {
  res.status(404).json({ error: 'API 接口不存在' });
});

// Serve built Vite frontend in production
const clientDist = resolve(process.cwd(), 'dist');
if (existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.get('*', (_req, res) => {
    res.sendFile(resolve(clientDist, 'index.html'));
  });
}

// Express error handler (malformed JSON, payload too large, etc.)
app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
  if (res.headersSent) {
    next(err);
    return;
  }
  const maybeErr = err as { type?: string; status?: number };
  if (maybeErr?.type === 'entity.too.large') {
    res.status(413).json({ error: '请求体过大（上限 6MB），请压缩图片后重试' });
    return;
  }
  if (maybeErr?.type === 'entity.parse.failed' || err instanceof SyntaxError) {
    res.status(400).json({ error: '请求体 JSON 格式错误' });
    return;
  }
  console.error('Unhandled server error:', err);
  res.status(500).json({ error: '服务端内部错误，请稍后重试' });
});

const server = app.listen(port, () => {
  console.log(`NutriAgent server listening on http://localhost:${port}`);
});

function gracefulShutdown(signal: string) {
  console.log(`Received ${signal}, shutting down NutriAgent server...`);
  server.close(() => {
    try {
      closeDb();
    } catch {
      // ignore close errors
    }
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 5000).unref();
}

process.on('SIGINT', () => gracefulShutdown('SIGINT'));
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
