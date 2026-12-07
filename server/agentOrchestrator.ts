import { randomUUID } from 'node:crypto';
import { recordEvent, saveAnalysis } from './db.js';
import { evaluateSafetyGuardrails } from './guardrails.js';
import { callLlmJson, resolveLlmConfig } from './llmClient.js';
import {
  aggregateMealTotals,
  calculateUserTargets,
  computeMealScore,
  findBestDbEntry,
  lookupFoodDatabase,
} from './nutritionEngine.js';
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

  // Step 3: Grounding lookup in Chinese food reference DB
  const s3Start = Date.now();
  const dbMatches = lookupFoodDatabase(params.inputText);
  agentTrace.push({
    step: 3,
    name: '中国常见膳食营养库检索',
    tool: 'lookupFoodDatabase',
    status: 'completed',
    detail:
      dbMatches.length > 0
        ? `命中 ${dbMatches.length} 条标准参考数据（${dbMatches.map((m) => m.name).join('、')}）`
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
    dbMatches,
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
  const normalizedItems: AnalyzedFoodItem[] = (chosen.items || []).map((item) => {
    const dbMatch = findBestDbEntry(item.name);
    const useDb = Boolean(dbMatch && (mode === 'demo_fallback' || !item.kcal || item.kcal <= 0));
    return {
      name: item.name,
      estimatedPortion: item.estimatedPortion || dbMatch?.servingDesc || '1份',
      kcal: Math.max(0, Math.round(useDb && dbMatch ? dbMatch.kcal : Number(item.kcal) || dbMatch?.kcal || 180)),
      proteinG:
        Math.round(
          (useDb && dbMatch ? dbMatch.proteinG : Number(item.proteinG) ?? dbMatch?.proteinG ?? 8) * 10
        ) / 10,
      carbsG:
        Math.round(
          (useDb && dbMatch ? dbMatch.carbsG : Number(item.carbsG) ?? dbMatch?.carbsG ?? 20) * 10
        ) / 10,
      fatG:
        Math.round(
          (useDb && dbMatch ? dbMatch.fatG : Number(item.fatG) ?? dbMatch?.fatG ?? 6) * 10
        ) / 10,
      fiberG:
        Math.round(
          (useDb && dbMatch ? dbMatch.fiberG : Number(item.fiberG) ?? dbMatch?.fiberG ?? 1.5) * 10
        ) / 10,
      sodiumMg: Math.round(
        useDb && dbMatch ? dbMatch.sodiumMg : Number(item.sodiumMg) ?? dbMatch?.sodiumMg ?? 350
      ),
      source: dbMatch ? 'nutrition_db' : 'llm_estimate',
      matchedRefName: dbMatch?.name,
      note: item.note || dbMatch?.hiddenRisk,
    };
  });

  const summary = aggregateMealTotals(normalizedItems);
  const nutritionScore = computeMealScore(summary, targets, params.profile.goal);
  const mealShareOfTargetPct = Math.round((summary.totalKcal / Math.max(1, targets.targetKcal)) * 100);
  const dbMatchedCount = normalizedItems.filter((i) => i.source === 'nutrition_db').length;

  agentTrace.push({
    step: 5,
    name: '确定性汇总校验与评分',
    tool: 'aggregateMealTotals + computeMealScore',
    status: 'completed',
    detail: `合计 ${summary.totalKcal} kcal（蛋白${summary.proteinPct}% / 碳水${summary.carbsPct}% / 脂肪${summary.fatPct}%），营养库锚定率 ${dbMatchedCount}/${normalizedItems.length}`,
    durationMs: Date.now() - s5Start,
  });

  const latencyMs = Date.now() - startedAt;

  const response: MealAnalysisResponse = {
    analysisId,
    mealTitle: chosen.mealTitle || normalizedItems.map((i) => i.name).slice(0, 2).join(' + ') || '本餐饮食分析',
    mealType: chosen.mealType || params.mealTypeHint || 'lunch',
    items: normalizedItems,
    summary,
    targets,
    mealShareOfTargetPct,
    nutritionScore,
    highlights: chosen.highlights?.length ? chosen.highlights : fallbackOutput.highlights || [],
    risks: chosen.risks?.length ? chosen.risks : fallbackOutput.risks || [],
    recommendations: chosen.recommendations?.length
      ? chosen.recommendations
      : fallbackOutput.recommendations || [],
    nextMealSuggestion: chosen.nextMealSuggestion || fallbackOutput.nextMealSuggestion!,
    guardrail,
    agentTrace,
    meta: {
      provider: llmConfig.provider,
      model: llmConfig.model,
      latencyMs,
      dbMatchedCount,
      totalItemsCount: normalizedItems.length,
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
    totalItemsCount: normalizedItems.length,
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

  const fallbackPlan = buildDemoMealPlan(req, targets, budgetKcal);
  const chosen = llmPlan && Array.isArray(llmPlan.meals) && llmPlan.meals.length > 0 ? llmPlan : fallbackPlan;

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
    headline: chosen.headline || fallbackPlan.headline!,
    targets,
    scenarioLabel: SCENARIO_LABEL[req.scenario],
    meals: chosen.meals || fallbackPlan.meals!,
    shoppingOrOrderingTips: chosen.shoppingOrOrderingTips?.length
      ? chosen.shoppingOrOrderingTips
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
  dbMatches: ReturnType<typeof lookupFoodDatabase>,
  profile: UserProfile,
  targets: ReturnType<typeof calculateUserTargets>
): LlmMealOutput {
  const items =
    dbMatches.length > 0
      ? dbMatches.map((entry) => ({
          name: entry.name,
          estimatedPortion: entry.servingDesc,
          kcal: entry.kcal,
          proteinG: entry.proteinG,
          carbsG: entry.carbsG,
          fatG: entry.fatG,
          fiberG: entry.fiberG,
          sodiumMg: entry.sodiumMg,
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
  budgetKcal: number
): LlmPlanOutput {
  const isPartial = Boolean(req.remainingKcal && req.remainingKcal > 250);
  const s = req.scenario;

  if (isPartial) {
    return {
      headline: `${SCENARIO_LABEL[s]} · 剩余 ${budgetKcal} kcal 精准补齐方案`,
      meals: [
        {
          mealTime: '下一顿正餐',
          title: s === 'convenience' ? '便利店高蛋白稳糖组合' : '低油高蛋白均衡搭配',
          orderText:
            s === 'convenience'
              ? '即食鸡胸肉1袋 + 溏心蛋1个 + 生菜沙拉(油醋汁) + 烤红薯1小个'
              : s === 'canteen'
                ? '去皮卤鸡腿或白灼虾1份 + 清炒西兰花1份(过水) + 半碗杂粮饭'
                : s === 'home_cook'
                  ? '番茄豆腐虾仁煲（虾仁150g+嫩豆腐150g+番茄2个）+ 玉米半根'
                  : '轻食波奇饭/烤鸡胸荞麦面（备注：酱汁分装放一半，不加脆片）',
          kcal: Math.min(560, Math.round(budgetKcal * 0.78)),
          proteinG: 36,
          carbsG: 48,
          fatG: 14,
          estimatedCostYuan: s === 'home_cook' ? 16 : 26,
          whyItFits: `高蛋白密度（36g）且控制烹调隐形油，精准贴合今日剩余热量预算。`,
        },
        {
          mealTime: '晚间加餐（若饿）',
          title: '零负担蛋白垫饥',
          orderText: '无糖希腊酸奶 1杯(150g) + 蓝莓/黄瓜几片',
          kcal: 120,
          proteinG: 10,
          carbsG: 10,
          fatG: 4,
          estimatedCostYuan: 8,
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

  return {
    headline: `一日 ${targets.targetKcal} kcal · ${GOAL_LABEL[req.profile.goal]}（${SCENARIO_LABEL[s]}版）`,
    meals: [
      {
        mealTime: '早餐 (约25%)',
        title: '快手稳糖启动餐',
        orderText:
          s === 'convenience'
            ? '全麦三明治1份 + 水煮蛋1个 + 无糖拿铁/无糖豆浆'
            : '水煮蛋2个 + 无糖纯豆浆1杯 + 蒸红薯1个(约150g)',
        kcal: Math.round(targets.targetKcal * 0.25),
        proteinG: 22,
        carbsG: 45,
        fatG: 12,
        estimatedCostYuan: 12,
        whyItFits: '优质蛋白+慢碳水组合，避免上午10点犯困或低血糖暴食。',
      },
      {
        mealTime: '午餐 (约40%)',
        title: s === 'takeout' ? '高饱腹低隐形油外卖' : '黄金比例主食餐',
        orderText:
          s === 'takeout'
            ? '隆江/黄焖鸡替换方案：去皮白切鸡/烧鸭(瘦)饭（少饭、青菜加倍、不浇卤汁）或 鸡胸藜麦能量碗'
            : s === 'canteen'
              ? '清蒸鱼/酱牛肉1份 + 清炒时蔬2份 + 杂粮饭1小碗'
              : '即食鸡胸肉120g + 金枪鱼饭团1个 + 玉米1根 + 圣女果1盒',
        kcal: Math.round(targets.targetKcal * 0.4),
        proteinG: 38,
        carbsG: 65,
        fatG: 16,
        estimatedCostYuan: 28,
        whyItFits: '保证午后工作精力充沛，同时把全天最重要的蛋白质稳稳吃够。',
      },
      {
        mealTime: '晚餐 (约30%)',
        title: '轻负担高纤维收口餐',
        orderText:
          s === 'home_cook'
            ? '白灼基围虾150g + 蒜蓉油麦菜200g + 蒸南瓜150g'
            : '麻辣烫清汤版（选娃娃菜/菠菜/豆腐/牛肉片/魔芋丝，不选油炸丸子，麻酱减半不喝汤）',
        kcal: Math.round(targets.targetKcal * 0.3),
        proteinG: 32,
        carbsG: 36,
        fatG: 11,
        estimatedCostYuan: 24,
        whyItFits: '晚餐适度降低精制碳水，提升钾和膳食纤维，第二天不易水肿。',
      },
      {
        mealTime: '下午加餐 (约5%)',
        title: '防暴食防线',
        orderText: '无糖酸奶1杯 或 原味巴旦木10颗 + 黑咖啡',
        kcal: Math.round(targets.targetKcal * 0.05),
        proteinG: 8,
        carbsG: 8,
        fatG: 5,
        estimatedCostYuan: 9,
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
