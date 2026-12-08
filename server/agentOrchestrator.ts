import { randomUUID } from 'node:crypto';
import { recordEvent, saveAnalysis } from './db.js';
import { evaluateSafetyGuardrails } from './guardrails.js';
import { callLlmJson, resolveLlmConfig } from './llmClient.js';
import {
  aggregateMealTotals,
  calculateUserTargets,
  computeMealScore,
  findBestDbEntry,
  lookupFoodDatabaseWithQuantities,
  type MatchedFoodWithQuantity,
} from './nutritionEngine.js';
import { sanitizeMealType, toFiniteNumber } from './validation.js';
import type {
  ActionRecommendation,
  AgentStepTrace,
  AnalyzedFoodItem,
  DiningScenario,
  LlmClientOverride,
  MealAnalysisResponse,
  MealPlanRequest,
  MealPlanResponse,
  UserProfile,
} from './types.js';

interface LlmMealOutput {
  mealTitle?: string;
  mealType?: 'breakfast' | 'lunch' | 'dinner' | 'snack';
  items?: Array<{
    name: string;
    estimatedPortion?: string;
    kcal?: number;
    proteinG?: number;
    carbsG?: number;
    fatG?: number;
    fiberG?: number;
    sodiumMg?: number;
    note?: string;
  }>;
  highlights?: string[];
  risks?: string[];
  recommendations?: ActionRecommendation[];
  nextMealSuggestion?: {
    title: string;
    scenario: string;
    dishes: string[];
    estimatedKcal: number;
    proteinG: number;
    reason: string;
  };
}

interface LlmPlanOutput {
  headline?: string;
  meals?: Array<{
    mealTime: string;
    title: string;
    orderText: string;
    kcal: number;
    proteinG: number;
    carbsG: number;
    fatG: number;
    estimatedCostYuan?: number;
    whyItFits: string;
  }>;
  shoppingOrOrderingTips?: string[];
}

const GOAL_LABEL: Record<UserProfile['goal'], string> = {
  fat_loss: '科学减脂',
  muscle_gain: '增肌塑形',
  blood_sugar: '稳糖控GI',
  balanced: '日常均衡',
};

const SCENARIO_LABEL: Record<DiningScenario, string> = {
  takeout: '外卖点单',
  canteen: '公司/学校食堂',
  convenience: '便利店组合',
  home_cook: '快手自炊',
};

export async function analyzeMealWithAgent(params: {
  sessionId: string;
  inputText: string;
  mealTypeHint?: 'breakfast' | 'lunch' | 'dinner' | 'snack';
  imageDataUrl?: string;
  profile: UserProfile;
  llmOverride?: LlmClientOverride;
}): Promise<MealAnalysisResponse> {
  const startedAt = Date.now();
  const analysisId = randomUUID();
  const agentTrace: AgentStepTrace[] = [];

  // Step 1: Deterministic BMR/TDEE Target Calculation
  const s1Start = Date.now();
  const targets = calculateUserTargets(params.profile);
  agentTrace.push({
    step: 1,
    name: '计算代谢与营养目标',
    tool: 'calculateUserTargets(Mifflin-St Jeor)',
    status: 'completed',
    detail: `目标热量 ${targets.targetKcal} kcal/天（蛋白 ${targets.proteinG}g / 碳水 ${targets.carbsG}g / 脂肪 ${targets.fatG}g）`,
    durationMs: Date.now() - s1Start,
  });

  // Step 2: Safety & Clinical Boundary Guardrails
  const s2Start = Date.now();
  const guardrail = evaluateSafetyGuardrails(params.inputText, params.profile, targets);
  agentTrace.push({
    step: 2,
    name: '安全与医疗边界护栏检测',
    tool: 'evaluateSafetyGuardrails',
    status: guardrail.triggered ? 'warning' : 'completed',
    detail: guardrail.triggered
      ? `触发护栏：${guardrail.flags.join('、')}`
      : '未触发特殊人群或极端热量风险',
    durationMs: Date.now() - s2Start,
  });

  // Step 3: Grounding lookup in Chinese food reference DB (with adjacent quantity parsing)
  const s3Start = Date.now();
  const dbMatchesWithQty = lookupFoodDatabaseWithQuantities(params.inputText);
  const dbMatches = dbMatchesWithQty.map((m) => m.entry);
  agentTrace.push({
    step: 3,
    name: '中国常见膳食营养库检索',
    tool: 'lookupFoodDatabase',
    status: 'completed',
    detail:
      dbMatchesWithQty.length > 0
        ? `命中 ${dbMatchesWithQty.length} 条标准参考数据（${dbMatchesWithQty
            .map((m) => (m.multiplier !== 1 ? `${m.entry.name} ×${m.multiplier}` : m.entry.name))
            .join('、')}）`
        : '未直接命中标准词条，将由大模型拆解食材后再做数值校验',
    durationMs: Date.now() - s3Start,
  });

  // Step 4: LLM Structured Analysis (or Demo / Graceful Fallback)
  const llmConfig = resolveLlmConfig(params.llmOverride);
  const s4Start = Date.now();
  let mode: 'live_llm' | 'demo_fallback' = 'live_llm';
  let llmRaw: LlmMealOutput | null = null;
  let llmNote = '';

  if (llmConfig.provider !== 'demo') {
    const dbContext =
      dbMatches.length > 0
        ? JSON.stringify(
            dbMatches.map((d) => ({
              name: d.name,
              servingDesc: d.servingDesc,
              kcal: d.kcal,
              proteinG: d.proteinG,
              carbsG: d.carbsG,
              fatG: d.fatG,
              fiberG: d.fiberG,
              sodiumMg: d.sodiumMg,
              hiddenRisk: d.hiddenRisk,
            })),
            null,
            2
          )
        : '无直接命中，请按中国常见餐饮份量合理估算。';

    const systemPrompt = `你是“轻食策 NutriAgent”，一位专业、务实、接地气的中国注册营养师风格 AI Agent。
你的任务是根据用户的餐饮描述（或餐食图片）和个人营养目标，输出严格合法的 JSON。
规则：
1. 必须优先参考【标准食物营养库参考】中的数值，不要凭空捏造明显偏离常识的热量；注意拆解隐形油盐糖（如外卖汤汁、奶茶糖分、炒菜明油）。
2. 禁止做医疗诊断或开药；如果触发安全护栏，语气保持温和科学。
3. 建议必须具体可执行（例如外卖怎么备注、便利店买什么补蛋白、下一顿具体怎么吃）。
4. 必须严格输出以下 JSON 结构（不要输出任何额外文字）：
{
  "mealTitle": "简短菜品组合标题",
  "mealType": "breakfast|lunch|dinner|snack",
  "items": [
    {
      "name": "食物名称",
      "estimatedPortion": "估算份量（如1份约350g）",
      "kcal": 数字,
      "proteinG": 数字,
      "carbsG": 数字,
      "fatG": 数字,
      "fiberG": 数字,
      "sodiumMg": 数字,
      "note": "隐形热量或营养点评"
    }
  ],
  "highlights": ["本餐做得好的地方，最多2条"],
  "risks": ["需要注意的营养短板或隐形风险，最多3条"],
  "recommendations": [
    {
      "title": "可执行微调动作",
      "category": "next_meal|takeout_swap|hydration_activity|portion_tip",
      "description": "具体做法"
    }
  ],
  "nextMealSuggestion": {
    "title": "下一顿推荐组合名称",
    "scenario": "外卖/食堂/便利店",
    "dishes": ["具体菜品1", "具体菜品2"],
    "estimatedKcal": 数字,
    "proteinG": 数字,
    "reason": "为什么这样搭配能平衡今天全天营养"
  }
}`;

    const userPrompt = `【用户画像与目标】
- 目标：${GOAL_LABEL[params.profile.goal]}
- 每日目标热量：${targets.targetKcal} kcal（蛋白 ${targets.proteinG}g / 碳水 ${targets.carbsG}g / 脂肪 ${targets.fatG}g / 膳食纤维 ${targets.fiberG}g）
- 个人偏好/限制：${params.profile.preferences || '无特殊说明'}
- 餐次提示：${params.mealTypeHint || '自动判断'}
${guardrail.triggered ? `- 安全护栏提示：${guardrail.bannerMessage}` : ''}

【标准食物营养库参考】
${dbContext}

【用户本餐输入】
${params.inputText || '请根据上传的餐食图片识别食物并分析营养'}
${params.imageDataUrl && !llmConfig.visionSupported ? '\n（注意：当前所选模型不支持图片直传，请优先依据文字描述；若文字过少请在 note 中说明）' : ''}`;

    try {
      llmRaw = await callLlmJson<LlmMealOutput>({
        config: llmConfig,
        systemPrompt,
        userPrompt,
        imageDataUrl: llmConfig.visionSupported ? params.imageDataUrl : undefined,
      });
      llmNote = `已通过 ${llmConfig.provider} (${llmConfig.model}) 完成食材拆解与个性化建议生成`;
    } catch (err) {
      mode = 'demo_fallback';
      llmNote = `在线模型调用失败，已自动降级为确定性营养引擎兜底：${
        err instanceof Error ? err.message : '未知错误'
      }`;
    }
  } else {
    mode = 'demo_fallback';
    llmNote = '当前为内置演示模式（未配置 API Key），使用本地营养库与规则引擎生成完整结构化分析';
  }

  // Build deterministic fallback if needed
  const fallbackOutput = buildDemoMealOutput(
    params.inputText,
    params.mealTypeHint || 'lunch',
    dbMatchesWithQty,
    params.profile,
    targets
  );

  const chosen = llmRaw && Array.isArray(llmRaw.items) && llmRaw.items.length > 0 ? llmRaw : fallbackOutput;
  if (chosen === fallbackOutput && mode === 'live_llm') {
    mode = 'demo_fallback';
    llmNote = '模型返回空食材列表，已自动切换本地营养引擎保障结果可用';
  }

  agentTrace.push({
    step: 4,
    name: 'Agent 食材拆解与个性化生成',
    tool: mode === 'live_llm' ? `${llmConfig.provider}:${llmConfig.model}` : 'deterministic_rule_engine',
    status: mode === 'live_llm' ? 'completed' : 'fallback',
    detail: llmNote,
    durationMs: Date.now() - s4Start,
  });

  // Step 5: Deterministic Macro Aggregation & Verification
  const s5Start = Date.now();
  const normalizedItems: AnalyzedFoodItem[] = (chosen.items || [])
    .filter((item) => item && typeof item.name === 'string' && item.name.trim().length > 0)
    .map((item) => {
      const dbMatch = findBestDbEntry(item.name);
      const llmKcal = toFiniteNumber(item.kcal, -1, -1, 10000);
      const useDbBase = Boolean(dbMatch && llmKcal <= 0);
      const fallbackKcal = dbMatch?.kcal ?? 180;

      const kcal = Math.round(useDbBase && dbMatch ? dbMatch.kcal : llmKcal > 0 ? llmKcal : fallbackKcal);
      const proteinG =
        Math.round(
          (useDbBase && dbMatch
            ? dbMatch.proteinG
            : toFiniteNumber(item.proteinG, dbMatch?.proteinG ?? 8, 0, 500)) * 10
        ) / 10;
      const carbsG =
        Math.round(
          (useDbBase && dbMatch
            ? dbMatch.carbsG
            : toFiniteNumber(item.carbsG, dbMatch?.carbsG ?? 20, 0, 800)) * 10
        ) / 10;
      const fatG =
        Math.round(
          (useDbBase && dbMatch
            ? dbMatch.fatG
            : toFiniteNumber(item.fatG, dbMatch?.fatG ?? 6, 0, 400)) * 10
        ) / 10;
      const fiberG =
        Math.round(
          (useDbBase && dbMatch
            ? dbMatch.fiberG
            : toFiniteNumber(item.fiberG, dbMatch?.fiberG ?? 1.5, 0, 150)) * 10
        ) / 10;
      const sodiumMg = Math.round(
        useDbBase && dbMatch
          ? dbMatch.sodiumMg
          : toFiniteNumber(item.sodiumMg, dbMatch?.sodiumMg ?? 350, 0, 15000)
      );

      return {
        name: item.name.trim(),
        estimatedPortion:
          typeof item.estimatedPortion === 'string' && item.estimatedPortion.trim()
            ? item.estimatedPortion.trim()
            : dbMatch?.servingDesc || '1份',
        kcal,
        proteinG,
        carbsG,
        fatG,
        fiberG,
        sodiumMg,
        source: dbMatch ? 'nutrition_db' : 'llm_estimate',
        matchedRefName: dbMatch?.name,
        note: (typeof item.note === 'string' && item.note.trim()) || dbMatch?.hiddenRisk,
      };
    });

  const finalItems = normalizedItems.length > 0 ? normalizedItems : [
    {
      name: params.inputText.trim() || '常规简餐',
      estimatedPortion: '1份',
      kcal: 540,
      proteinG: 24,
      carbsG: 65,
      fatG: 19,
      fiberG: 3.5,
      sodiumMg: 1120,
      source: 'llm_estimate' as const,
      note: '已按常规中式简餐默认估算',
    },
  ];

  const summary = aggregateMealTotals(finalItems);
  const nutritionScore = computeMealScore(summary, targets, params.profile.goal);
  const mealShareOfTargetPct = Math.round((summary.totalKcal / Math.max(1, targets.targetKcal)) * 100);
  const dbMatchedCount = finalItems.filter((i) => i.source === 'nutrition_db').length;

  agentTrace.push({
    step: 5,
    name: '确定性汇总校验与评分',
    tool: 'aggregateMealTotals + computeMealScore',
    status: 'completed',
    detail: `合计 ${summary.totalKcal} kcal（蛋白${summary.proteinPct}% / 碳水${summary.carbsPct}% / 脂肪${summary.fatPct}%），营养库锚定率 ${dbMatchedCount}/${finalItems.length}`,
    durationMs: Date.now() - s5Start,
  });

  const latencyMs = Date.now() - startedAt;

  const validRecommendations = Array.isArray(chosen.recommendations)
    ? chosen.recommendations.filter(
        (r): r is ActionRecommendation =>
          Boolean(r && typeof r.title === 'string' && typeof r.description === 'string')
      )
    : [];

  const rawNext = chosen.nextMealSuggestion;
  const nextMealSuggestion =
    rawNext &&
    typeof rawNext.title === 'string' &&
    Array.isArray(rawNext.dishes) &&
    rawNext.dishes.length > 0
      ? {
          title: rawNext.title,
          scenario: typeof rawNext.scenario === 'string' && rawNext.scenario ? rawNext.scenario : '外卖 / 便利店皆可',
          dishes: rawNext.dishes.filter((d): d is string => typeof d === 'string' && d.trim().length > 0),
          estimatedKcal: Math.round(toFiniteNumber(rawNext.estimatedKcal, fallbackOutput.nextMealSuggestion!.estimatedKcal, 100, 2000)),
          proteinG: Math.round(toFiniteNumber(rawNext.proteinG, fallbackOutput.nextMealSuggestion!.proteinG, 5, 150)),
          reason: typeof rawNext.reason === 'string' && rawNext.reason ? rawNext.reason : fallbackOutput.nextMealSuggestion!.reason,
        }
      : fallbackOutput.nextMealSuggestion!;

  const response: MealAnalysisResponse = {
    analysisId,
    mealTitle:
      (typeof chosen.mealTitle === 'string' && chosen.mealTitle.trim()) ||
      finalItems.map((i) => i.name).slice(0, 2).join(' + ') ||
      '本餐饮食分析',
    mealType: sanitizeMealType(chosen.mealType) || params.mealTypeHint || 'lunch',
    items: finalItems,
    summary,
    targets,
    mealShareOfTargetPct,
    nutritionScore,
    highlights: Array.isArray(chosen.highlights) && chosen.highlights.length > 0
      ? chosen.highlights.filter((h): h is string => typeof h === 'string' && h.trim().length > 0)
      : fallbackOutput.highlights || [],
    risks: Array.isArray(chosen.risks) && chosen.risks.length > 0
      ? chosen.risks.filter((r): r is string => typeof r === 'string' && r.trim().length > 0)
      : fallbackOutput.risks || [],
    recommendations:
      validRecommendations.length > 0
        ? validRecommendations
        : fallbackOutput.recommendations || [],
    nextMealSuggestion,
    guardrail,
    agentTrace,
    meta: {
      provider: llmConfig.provider,
      model: llmConfig.model,
      latencyMs,
      dbMatchedCount,
      totalItemsCount: finalItems.length,
      mode,
    },
  };

  saveAnalysis({
    sessionId: params.sessionId,
    inputText: params.inputText || '[图片识别餐食]',
    hasImage: Boolean(params.imageDataUrl),
    goal: params.profile.goal,
    response,
  });

  recordEvent({
    sessionId: params.sessionId,
    eventType: 'analyze_meal',
    endpoint: '/api/analyze',
    provider: llmConfig.provider,
    model: llmConfig.model,
    mode,
    latencyMs,
    dbMatchedCount,
    totalItemsCount: finalItems.length,
    guardrailTriggered: guardrail.triggered,
  });

  return response;
}

export async function generateMealPlanWithAgent(req: MealPlanRequest): Promise<MealPlanResponse> {
  const startedAt = Date.now();
  const planId = randomUUID();
  const agentTrace: AgentStepTrace[] = [];

  const s1Start = Date.now();
  const targets = calculateUserTargets(req.profile);
  const budgetKcal = req.remainingKcal && req.remainingKcal > 250 ? req.remainingKcal : targets.targetKcal;
  const budgetProtein =
    req.remainingProteinG && req.remainingProteinG > 15 ? req.remainingProteinG : targets.proteinG;

  agentTrace.push({
    step: 1,
    name: '目标热量与剩余蛋白预算计算',
    tool: 'calculateUserTargets',
    status: 'completed',
    detail: `规划预算 ${budgetKcal} kcal / 蛋白 ${budgetProtein}g（场景：${SCENARIO_LABEL[req.scenario]}）`,
    durationMs: Date.now() - s1Start,
  });

  const s2Start = Date.now();
  const guardrail = evaluateSafetyGuardrails(req.note || '', req.profile, targets);
  agentTrace.push({
    step: 2,
    name: '安全护栏与限制校验',
    tool: 'evaluateSafetyGuardrails',
    status: guardrail.triggered ? 'warning' : 'completed',
    detail: guardrail.triggered ? `触发护栏：${guardrail.flags.join('、')}` : '安全校验通过',
    durationMs: Date.now() - s2Start,
  });

  const llmConfig = resolveLlmConfig(req.llmOverride);
  const s3Start = Date.now();
  let mode: 'live_llm' | 'demo_fallback' = 'live_llm';
  let llmPlan: LlmPlanOutput | null = null;
  let traceDetail = '';

  if (llmConfig.provider !== 'demo') {
    const systemPrompt = `你是“轻食策 NutriAgent”，擅长为中国上班族和学生党定制高依从性的日常配餐方案。
请严格输出合法 JSON，禁止任何额外文本。
要求：方案必须贴合用户选择的就餐场景（如外卖、食堂、便利店或快手自炊），给出可以直接照着点单或购买的具体菜品与份量。
JSON 格式：
{
  "headline": "方案一句话主题",
  "meals": [
    {
      "mealTime": "早餐 / 午餐 / 晚餐 / 加餐",
      "title": "搭配标题",
      "orderText": "可直接复制的点单/选菜内容",
      "kcal": 数字,
      "proteinG": 数字,
      "carbsG": 数字,
      "fatG": 数字,
      "estimatedCostYuan": 数字,
      "whyItFits": "匹配用户目标的原因"
    }
  ],
  "shoppingOrOrderingTips": ["3条避坑或点单备注技巧"]
}`;

    const userPrompt = `【用户画像】
- 目标：${GOAL_LABEL[req.profile.goal]}
- 规划热量预算：${budgetKcal} kcal（其中今日总目标 ${targets.targetKcal} kcal）
- 目标蛋白质：${budgetProtein} g
- 就餐场景：${SCENARIO_LABEL[req.scenario]}
- 单天/单次参考预算：${req.budgetYuan ? `${req.budgetYuan}元以内` : '经济实惠即可'}
- 饮食忌口或备注：${req.profile.preferences || '无'}；${req.note || ''}
${req.remainingKcal ? '（注意：用户提供了“今日剩余预算”，请重点规划接下来1-2餐即可）' : '（请规划完整一日三餐+加餐）'}`;

    try {
      llmPlan = await callLlmJson<LlmPlanOutput>({
        config: llmConfig,
        systemPrompt,
        userPrompt,
      });
      traceDetail = `已通过 ${llmConfig.provider} (${llmConfig.model}) 生成场景化配餐`;
    } catch (err) {
      mode = 'demo_fallback';
      traceDetail = `在线模型不可用，已切换本地配餐引擎：${err instanceof Error ? err.message : '未知错误'}`;
    }
  } else {
    mode = 'demo_fallback';
    traceDetail = '演示模式：使用本地场景化营养模板引擎生成配餐';
  }

  const fallbackPlan = buildDemoMealPlan(req, targets, budgetKcal, budgetProtein);
  const rawMeals = llmPlan && Array.isArray(llmPlan.meals) ? llmPlan.meals : [];
  const normalizedPlanMeals = rawMeals
    .filter((m) => m && typeof m.title === 'string' && typeof m.orderText === 'string')
    .map((m) => ({
      mealTime: typeof m.mealTime === 'string' && m.mealTime.trim() ? m.mealTime.trim() : '正餐',
      title: m.title.trim(),
      orderText: m.orderText.trim(),
      kcal: Math.round(toFiniteNumber(m.kcal, 450, 50, 2500)),
      proteinG: Math.round(toFiniteNumber(m.proteinG, 25, 0, 200)),
      carbsG: Math.round(toFiniteNumber(m.carbsG, 45, 0, 350)),
      fatG: Math.round(toFiniteNumber(m.fatG, 14, 0, 150)),
      estimatedCostYuan:
        m.estimatedCostYuan !== undefined
          ? Math.round(toFiniteNumber(m.estimatedCostYuan, 25, 1, 500))
          : undefined,
      whyItFits:
        typeof m.whyItFits === 'string' && m.whyItFits.trim()
          ? m.whyItFits.trim()
          : '营养配比贴合当前健康目标与热量预算。',
    }));

  const useFallbackPlan = normalizedPlanMeals.length === 0;
  if (useFallbackPlan && mode === 'live_llm') {
    mode = 'demo_fallback';
    traceDetail = '模型返回空配餐列表，已自动切换本地场景化配餐引擎兜底';
  }
  const chosen = useFallbackPlan ? fallbackPlan : { ...llmPlan, meals: normalizedPlanMeals };

  agentTrace.push({
    step: 3,
    name: '场景化配餐方案生成',
    tool: mode === 'live_llm' ? `${llmConfig.provider}:${llmConfig.model}` : 'scenario_meal_planner',
    status: mode === 'live_llm' ? 'completed' : 'fallback',
    detail: traceDetail,
    durationMs: Date.now() - s3Start,
  });

  const latencyMs = Date.now() - startedAt;

  recordEvent({
    sessionId: req.sessionId,
    eventType: 'generate_plan',
    endpoint: '/api/plan',
    provider: llmConfig.provider,
    model: llmConfig.model,
    mode,
    latencyMs,
    guardrailTriggered: guardrail.triggered,
  });

  return {
    planId,
    headline:
      (typeof chosen.headline === 'string' && chosen.headline.trim()) || fallbackPlan.headline!,
    targets,
    scenarioLabel: SCENARIO_LABEL[req.scenario],
    meals: chosen.meals || fallbackPlan.meals!,
    shoppingOrOrderingTips:
      Array.isArray(chosen.shoppingOrOrderingTips) && chosen.shoppingOrOrderingTips.length > 0
        ? chosen.shoppingOrOrderingTips.filter(
            (tip): tip is string => typeof tip === 'string' && tip.trim().length > 0
          )
        : fallbackPlan.shoppingOrOrderingTips!,
    guardrail,
    agentTrace,
    meta: {
      provider: llmConfig.provider,
      model: llmConfig.model,
      latencyMs,
      mode,
    },
  };
}

function buildDemoMealOutput(
  inputText: string,
  mealType: 'breakfast' | 'lunch' | 'dinner' | 'snack',
  dbMatches: MatchedFoodWithQuantity[],
  profile: UserProfile,
  targets: ReturnType<typeof calculateUserTargets>
): LlmMealOutput {
  const items =
    dbMatches.length > 0
      ? dbMatches.map(({ entry, multiplier }) => ({
          name: multiplier !== 1 ? `${entry.name} ×${multiplier}` : entry.name,
          estimatedPortion:
            multiplier !== 1 ? `${multiplier} × ${entry.servingDesc}` : entry.servingDesc,
          kcal: Math.round(entry.kcal * multiplier),
          proteinG: Math.round(entry.proteinG * multiplier * 10) / 10,
          carbsG: Math.round(entry.carbsG * multiplier * 10) / 10,
          fatG: Math.round(entry.fatG * multiplier * 10) / 10,
          fiberG: Math.round(entry.fiberG * multiplier * 10) / 10,
          sodiumMg: Math.round(entry.sodiumMg * multiplier),
          note: entry.hiddenRisk,
        }))
      : [
          {
            name: inputText.trim() || '家常外卖简餐',
            estimatedPortion: '1份标准餐盒',
            kcal: 540,
            proteinG: 24,
            carbsG: 65,
            fatG: 19,
            fiberG: 3.5,
            sodiumMg: 1120,
            note: '未直接匹配到固定菜名，已按常规中式简餐估算（可补充具体主食与肉菜份量提升准确度）',
          },
        ];

  const totalKcal = items.reduce((s, i) => s + i.kcal, 0);
  const totalProtein = items.reduce((s, i) => s + i.proteinG, 0);
  const totalCarbs = items.reduce((s, i) => s + i.carbsG, 0);
  const totalSodium = items.reduce((s, i) => s + i.sodiumMg, 0);
  const totalFiber = items.reduce((s, i) => s + i.fiberG, 0);

  const highlights: string[] = [];
  const risks: string[] = [];
  const recommendations: ActionRecommendation[] = [];

  if (totalProtein >= 24) {
    highlights.push(`优质蛋白约 ${Math.round(totalProtein)}g，有助于维持肌肉量与餐后饱腹感`);
  } else {
    risks.push(`本餐蛋白质仅约 ${Math.round(totalProtein)}g，偏低容易在2-3小时后饥饿`);
    recommendations.push({
      title: '补齐20g优质蛋白',
      category: 'portion_tip',
      description: '可顺手加1个水煮蛋 + 1盒无糖豆浆或100g即食鸡胸肉，几乎不增加额外负担。',
    });
  }

  if (totalFiber >= 5) {
    highlights.push(`膳食纤维达到 ${totalFiber.toFixed(1)}g，有利于平稳餐后血糖`);
  } else {
    risks.push(`蔬菜与膳食纤维偏少（约 ${totalFiber.toFixed(1)}g），建议下顿补充深色绿叶菜`);
  }

  if (totalSodium >= 1100) {
    risks.push(`估算钠含量较高（约 ${totalSodium}mg，占全天建议上限的 ${Math.round((totalSodium / 2000) * 100)}%），易引起水肿`);
    recommendations.push({
      title: '外食控油控钠技巧',
      category: 'takeout_swap',
      description: '不喝汤底、少拌浓稠酱汁，餐后搭配500ml温水或无糖淡茶水帮助钠钾平衡。',
    });
  }

  if (totalCarbs > 75 || items.some((i) => i.name.includes('冰红茶') || i.name.includes('奶茶'))) {
    risks.push('精制碳水或含糖饮料占比较高，餐后易出现困倦与血糖波动');
    recommendations.push({
      title: '饮料无糖替换 + 餐后微活动',
      category: 'hydration_activity',
      description: '下次将含糖饮品替换为无糖乌龙茶/气泡水/冰美式（立省200+千卡）；本餐后散步15分钟有助于平抑血糖峰值。',
    });
  }

  if (recommendations.length === 0) {
    recommendations.push({
      title: '保持当前结构，注意慢吃',
      category: 'next_meal',
      description: '建议进餐顺序调整为“先吃蔬菜 → 再吃肉蛋 → 最后吃主食”，饱腹感更强。',
    });
  }

  const remainingKcal = Math.max(350, targets.targetKcal - totalKcal);
  const nextKcal = Math.min(550, Math.round(remainingKcal * 0.65));

  return {
    mealTitle: items.map((i) => i.name.replace(/（.*）/, '')).slice(0, 2).join(' + '),
    mealType,
    items,
    highlights: highlights.length ? highlights : ['能量摄入明确，便于做全天热量余量管理'],
    risks: risks.length ? risks : ['整体营养结构较为均衡，注意全天饮水达到1500ml以上'],
    recommendations,
    nextMealSuggestion: {
      title:
        profile.goal === 'fat_loss'
          ? '高蛋白低脂清淡收口餐'
          : profile.goal === 'blood_sugar'
            ? '低 GI 稳糖均衡搭配'
            : '优质蛋白与高纤维补充餐',
      scenario: '外卖 / 便利店皆可',
      dishes:
        profile.goal === 'fat_loss'
          ? ['清蒸鱼或白灼虾 150g', '蒜蓉西兰花/白灼生菜 1份', '蒸玉米半根或杂粮饭半碗']
          : ['香煎鸡胸肉或卤牛肉 150g', '凉拌木耳菠菜 1份', '杂粮饭 1小碗'],
      estimatedKcal: nextKcal,
      proteinG: 32,
      reason: `本餐已摄入 ${totalKcal} kcal，下一顿控制油脂并拉高蛋白至 30g+ 可稳稳对齐今日 ${targets.targetKcal} kcal 目标。`,
    },
  };
}

function buildDemoMealPlan(
  req: MealPlanRequest,
  targets: ReturnType<typeof calculateUserTargets>,
  budgetKcal: number,
  budgetProtein: number
): LlmPlanOutput {
  const isPartial = Boolean(req.remainingKcal && req.remainingKcal > 250);
  const s = req.scenario;

  if (isPartial) {
    const mainKcal = Math.min(680, Math.round(budgetKcal * 0.78));
    const snackKcal = Math.max(90, Math.min(220, budgetKcal - mainKcal));
    const mainProtein = Math.max(24, Math.min(55, Math.round(budgetProtein * 0.75)));
    const snackProtein = Math.max(8, Math.min(20, Math.round(budgetProtein - mainProtein)));
    const mainFat = Math.max(8, Math.round((mainKcal * 0.25) / 9));
    const mainCarbs = Math.max(20, Math.round((mainKcal - mainProtein * 4 - mainFat * 9) / 4));

    return {
      headline: `${SCENARIO_LABEL[s]} · 剩余 ${budgetKcal} kcal 精准补齐方案`,
      meals: [
        {
          mealTime: '下一顿正餐',
          title:
            s === 'convenience'
              ? '便利店高蛋白稳糖组合'
              : s === 'home_cook'
                ? '15分钟低脂快手蛋白煲'
                : '低油高蛋白均衡搭配',
          orderText:
            s === 'convenience'
              ? '即食鸡胸肉1袋 + 溏心蛋1个 + 生菜沙拉(油醋汁) + 烤红薯1小个'
              : s === 'canteen'
                ? '去皮卤鸡腿或白灼虾1份 + 清炒西兰花1份(过水) + 半碗杂粮饭'
                : s === 'home_cook'
                  ? '番茄豆腐虾仁煲（虾仁150g+嫩豆腐150g+番茄2个）+ 玉米半根'
                  : '轻食波奇饭/烤鸡胸荞麦面（备注：酱汁分装放一半，不加脆片）',
          kcal: mainKcal,
          proteinG: mainProtein,
          carbsG: mainCarbs,
          fatG: mainFat,
          estimatedCostYuan: s === 'home_cook' ? 16 : s === 'canteen' ? 18 : 26,
          whyItFits: `高蛋白密度（约 ${mainProtein}g）且控制烹调隐形油，精准贴合今日剩余热量预算。`,
        },
        {
          mealTime: '晚间加餐（若饿）',
          title: '零负担蛋白垫饥',
          orderText:
            s === 'home_cook'
              ? '温热无糖纯豆浆 1杯 + 煮毛豆 1小把'
              : '无糖希腊酸奶 1杯(150g) + 蓝莓/黄瓜几片',
          kcal: snackKcal,
          proteinG: snackProtein,
          carbsG: Math.max(6, Math.round((snackKcal - snackProtein * 4 - 36) / 4)),
          fatG: 4,
          estimatedCostYuan: s === 'home_cook' ? 6 : 9,
          whyItFits: '睡前不易引起血糖波动，同时补充晚间肌肉修复所需氨基酸。',
        },
      ],
      shoppingOrOrderingTips: [
        '外卖备注“少油少盐、酱汁分装”，通常能直接省下 100~180 kcal 隐形油脂。',
        '进餐顺序记住“先菜 → 再肉蛋 → 最后主食”，饱腹感能延长 1.5 小时。',
        '若晚上实在想喝饮料，优先选无糖气泡水、热乌龙茶或零糖电解质水。',
      ],
    };
  }

  const splitMeal = (ratio: number) => {
    const kcal = Math.round(targets.targetKcal * ratio);
    const proteinG = Math.max(6, Math.round(targets.proteinG * ratio));
    const fatG = Math.max(3, Math.round(targets.fatG * ratio));
    const carbsG = Math.max(6, Math.round(targets.carbsG * ratio));
    return { kcal, proteinG, carbsG, fatG };
  };

  const bMacros = splitMeal(0.25);
  const lMacros = splitMeal(0.4);
  const dMacros = splitMeal(0.3);
  const sMacros = splitMeal(0.05);

  const breakfastOrder: Record<DiningScenario, string> = {
    takeout: '全麦鸡肉蛋三明治1份 + 无糖豆浆/无糖冰拿铁1杯',
    canteen: '水煮蛋2个 + 无糖豆浆1杯 + 蒸玉米半根或杂粮馒头1小个',
    convenience: '全麦三明治1份 + 溏心蛋1个 + 无糖纯豆浆/黑咖啡',
    home_cook: '纯燕麦40g冲牛奶250ml + 水煮蛋2个 + 圣女果1小把',
  };

  const lunchOrder: Record<DiningScenario, string> = {
    takeout: '去皮白切鸡/烤鸡腿饭（备注：半份米饭、青菜加倍、不浇卤汁）或 鸡胸藜麦能量碗',
    canteen: '清蒸鱼/卤牛肉1份 + 清炒时蔬2份(沥油) + 杂粮饭1小碗',
    convenience: '即食鸡胸肉120g + 金枪鱼饭团1个 + 玉米1根 + 圣女果1盒',
    home_cook: '黑椒香煎鸡胸肉150g + 蒜蓉西兰花200g + 杂粮饭1小碗',
  };

  const dinnerOrder: Record<DiningScenario, string> = {
    takeout: '清汤麻辣烫（选娃娃菜/菠菜/嫩豆腐/鲜牛肉片/魔芋丝，不选油炸丸子，麻酱减半不喝汤）',
    canteen: '蒸蛋或豆腐烩虾仁1份 + 白灼绿叶菜1份 + 蒸南瓜/杂粮粥1小碗',
    convenience: '卤牛肉/鸡胸肉沙拉（油醋汁）+ 溏心蛋1个 + 无糖乌龙茶',
    home_cook: '白灼基围虾150g + 蒜蓉油麦菜200g + 蒸南瓜150g',
  };

  const snackOrder: Record<DiningScenario, string> = {
    takeout: '无糖希腊酸奶1杯 或 原味巴旦木10颗 + 冰美式',
    canteen: '低脂纯牛奶1盒 或 中等苹果1个',
    convenience: '无糖原味酸奶1杯(150g) + 0糖气泡水',
    home_cook: '无糖酸奶150g + 原味坚果10g',
  };

  return {
    headline: `一日 ${targets.targetKcal} kcal · ${GOAL_LABEL[req.profile.goal]}（${SCENARIO_LABEL[s]}版）`,
    meals: [
      {
        mealTime: '早餐 (约25%)',
        title: '快手稳糖启动餐',
        orderText: breakfastOrder[s],
        ...bMacros,
        estimatedCostYuan: s === 'home_cook' ? 8 : 12,
        whyItFits: '优质蛋白+慢碳水组合，避免上午10点犯困或低血糖暴食。',
      },
      {
        mealTime: '午餐 (约40%)',
        title: s === 'takeout' ? '高饱腹低隐形油外卖' : '黄金比例主食餐',
        orderText: lunchOrder[s],
        ...lMacros,
        estimatedCostYuan: s === 'home_cook' ? 15 : s === 'canteen' ? 18 : 28,
        whyItFits: '保证午后工作精力充沛，同时把全天最重要的蛋白质稳稳吃够。',
      },
      {
        mealTime: '晚餐 (约30%)',
        title: '轻负担高纤维收口餐',
        orderText: dinnerOrder[s],
        ...dMacros,
        estimatedCostYuan: s === 'home_cook' ? 14 : s === 'canteen' ? 16 : 24,
        whyItFits: '晚餐适度降低精制碳水，提升钾和膳食纤维，第二天不易水肿。',
      },
      {
        mealTime: '下午加餐 (约5%)',
        title: '防暴食防线',
        orderText: snackOrder[s],
        ...sMacros,
        estimatedCostYuan: s === 'home_cook' ? 5 : 9,
        whyItFits: '在下午4点提前垫饥，防止下班太饿导致晚餐点高油重口外卖。',
      },
    ],
    shoppingOrOrderingTips: [
      '把“看配料表前三位”养成习惯：尽量避开白砂糖、植脂末、起酥油排在前列的包装食品。',
      '点麻辣烫/轻食时，优先用“鲜牛肉/虾仁/嫩豆腐/鹌鹑蛋”代替淀粉肠和油炸丸子。',
      `今日饮水目标建议 ${Math.round(req.profile.weightKg * 32)} ml（约 6~8 杯），少量多次饮用。`,
    ],
  };
}
