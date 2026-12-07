import 'dotenv/config';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import cors from 'cors';
import express from 'express';
import { analyzeMealWithAgent, generateMealPlanWithAgent } from './agentOrchestrator.js';
import {
  deleteDailyLog,
  getAnalyticsSummary,
  getDailyLogs,
  recordEvent,
  saveDailyLog,
  saveFeedback,
} from './db.js';
import { resolveLlmConfig } from './llmClient.js';
import { calculateUserTargets, FOOD_DB } from './nutritionEngine.js';
import type { FeedbackPayload, MealPlanRequest, UserProfile } from './types.js';

const app = express();
const port = Number(process.env.PORT || 3001);

app.use(cors());
app.use(express.json({ limit: '6mb' }));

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
  const profile = req.body?.profile as UserProfile | undefined;
  if (!profile) {
    res.status(400).json({ error: '缺少个人档案 profile 参数' });
    return;
  }
  const targets = calculateUserTargets(profile);
  res.json({ targets });
});

app.post('/api/analyze', async (req, res) => {
  try {
    const { sessionId, inputText, mealTypeHint, imageDataUrl, profile, llmOverride } = req.body || {};

    if (!profile) {
      res.status(400).json({ error: '请先填写基础身体目标信息' });
      return;
    }
    if (!inputText?.trim() && !imageDataUrl) {
      res.status(400).json({ error: '请输入本餐吃了什么，或上传一张餐食照片' });
      return;
    }

    const result = await analyzeMealWithAgent({
      sessionId: sessionId || `guest-${randomUUID().slice(0, 8)}`,
      inputText: String(inputText || ''),
      mealTypeHint,
      imageDataUrl,
      profile,
      llmOverride,
    });

    res.json(result);
  } catch (error) {
    console.error('Analyze error:', error);
    res.status(500).json({
      error: error instanceof Error ? error.message : '分析服务暂时异常，请稍后重试',
    });
  }
});

app.post('/api/plan', async (req, res) => {
  try {
    const body = req.body as MealPlanRequest | undefined;
    if (!body?.profile || !body?.scenario) {
      res.status(400).json({ error: '缺少 profile 或就餐场景 scenario 参数' });
      return;
    }

    const result = await generateMealPlanWithAgent({
      ...body,
      sessionId: body.sessionId || `guest-${randomUUID().slice(0, 8)}`,
    });
    res.json(result);
  } catch (error) {
    console.error('Plan error:', error);
    res.status(500).json({
      error: error instanceof Error ? error.message : '配餐生成暂时异常，请稍后重试',
    });
  }
});

app.post('/api/feedback', (req, res) => {
  const payload = req.body as FeedbackPayload | undefined;
  if (!payload?.analysisId || !payload?.sessionId || (payload.rating !== 1 && payload.rating !== -1)) {
    res.status(400).json({ error: '无效的反馈参数' });
    return;
  }

  saveFeedback(payload);
  recordEvent({
    sessionId: payload.sessionId,
    eventType: 'feedback',
    endpoint: '/api/feedback',
  });
  res.json({ ok: true });
});

app.get('/api/logs', (req, res) => {
  const sessionId = String(req.query.sessionId || '');
  const logDate = req.query.logDate ? String(req.query.logDate) : undefined;
  if (!sessionId) {
    res.status(400).json({ error: '缺少 sessionId' });
    return;
  }
  const logs = getDailyLogs(sessionId, logDate);
  res.json({ logs });
});

app.post('/api/logs', (req, res) => {
  const { sessionId, logDate, mealType, summary, totalKcal, proteinG, carbsG, fatG } = req.body || {};
  if (!sessionId || !summary) {
    res.status(400).json({ error: '缺少打卡记录参数' });
    return;
  }
  const item = {
    id: randomUUID(),
    sessionId: String(sessionId),
    logDate: String(logDate || new Date().toISOString().slice(0, 10)),
    mealType: String(mealType || 'lunch'),
    summary: String(summary),
    totalKcal: Math.round(Number(totalKcal) || 0),
    proteinG: Number(proteinG) || 0,
    carbsG: Number(carbsG) || 0,
    fatG: Number(fatG) || 0,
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
  const sessionId = String(req.query.sessionId || '');
  if (!sessionId) {
    res.status(400).json({ error: '缺少 sessionId' });
    return;
  }
  deleteDailyLog(req.params.id, sessionId);
  res.json({ ok: true });
});

app.get('/api/analytics', (_req, res) => {
  const summary = getAnalyticsSummary();
  res.json(summary);
});

app.get('/api/analytics/export', (_req, res) => {
  const data = getAnalyticsSummary();
  const today = new Date().toISOString().slice(0, 10);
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

// Serve built Vite frontend in production
const clientDist = resolve(process.cwd(), 'dist');
if (existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.get('*', (_req, res) => {
    res.sendFile(resolve(clientDist, 'index.html'));
  });
}

app.listen(port, () => {
  console.log(`NutriAgent server listening on http://localhost:${port}`);
});
