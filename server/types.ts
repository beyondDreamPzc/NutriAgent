export type GoalType = 'fat_loss' | 'muscle_gain' | 'blood_sugar' | 'balanced';
export type GenderType = 'female' | 'male';
export type ActivityLevel = 'sedentary' | 'light' | 'moderate' | 'active';
export type DiningScenario = 'takeout' | 'canteen' | 'convenience' | 'home_cook';

export interface UserProfile {
  gender: GenderType;
  age: number;
  heightCm: number;
  weightKg: number;
  activity: ActivityLevel;
  goal: GoalType;
  preferences?: string; // e.g., "不吃香菜、乳糖不耐、预算30元内"
}

export interface DailyTargets {
  bmr: number;
  tdee: number;
  targetKcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  fiberG: number;
  sodiumLimitMg: number;
  formulaNote: string;
}

export interface FoodDbEntry {
  id: string;
  name: string;
  aliases: string[];
  servingDesc: string;
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  fiberG: number;
  sodiumMg: number;
  giLevel: 'low' | 'medium' | 'high';
  hiddenRisk?: string;
}

export interface AnalyzedFoodItem {
  name: string;
  estimatedPortion: string;
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  fiberG: number;
  sodiumMg: number;
  source: 'nutrition_db' | 'llm_estimate';
  matchedRefName?: string;
  note?: string;
}

export interface MacroSummary {
  totalKcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  fiberG: number;
  sodiumMg: number;
  proteinPct: number;
  carbsPct: number;
  fatPct: number;
}

export interface AgentStepTrace {
  step: number;
  name: string;
  tool?: string;
  status: 'completed' | 'fallback' | 'warning';
  detail: string;
  durationMs: number;
}

export interface GuardrailResult {
  triggered: boolean;
  severity: 'none' | 'caution' | 'medical_boundary';
  flags: string[];
  bannerMessage: string;
}

export interface ActionRecommendation {
  title: string;
  category: 'next_meal' | 'takeout_swap' | 'hydration_activity' | 'portion_tip';
  description: string;
}

export interface MealAnalysisResponse {
  analysisId: string;
  mealTitle: string;
  mealType: 'breakfast' | 'lunch' | 'dinner' | 'snack';
  items: AnalyzedFoodItem[];
  summary: MacroSummary;
  targets: DailyTargets;
  mealShareOfTargetPct: number;
  nutritionScore: number; // 0-100
  highlights: string[];
  risks: string[];
  recommendations: ActionRecommendation[];
  nextMealSuggestion: {
    title: string;
    scenario: string;
    dishes: string[];
    estimatedKcal: number;
    proteinG: number;
    reason: string;
  };
  guardrail: GuardrailResult;
  agentTrace: AgentStepTrace[];
  meta: {
    provider: string;
    model: string;
    latencyMs: number;
    dbMatchedCount: number;
    totalItemsCount: number;
    mode: 'live_llm' | 'demo_fallback';
  };
}

export interface MealPlanRequest {
  sessionId: string;
  profile: UserProfile;
  scenario: DiningScenario;
  budgetYuan?: number;
  remainingKcal?: number;
  remainingProteinG?: number;
  note?: string;
  llmOverride?: LlmClientOverride;
}

export interface PlannedMealOption {
  mealTime: string;
  title: string;
  orderText: string;
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  estimatedCostYuan?: number;
  whyItFits: string;
}

export interface MealPlanResponse {
  planId: string;
  headline: string;
  targets: DailyTargets;
  scenarioLabel: string;
  meals: PlannedMealOption[];
  shoppingOrOrderingTips: string[];
  guardrail: GuardrailResult;
  agentTrace: AgentStepTrace[];
  meta: {
    provider: string;
    model: string;
    latencyMs: number;
    mode: 'live_llm' | 'demo_fallback';
  };
}

export interface LlmClientOverride {
  provider?: 'openai_compatible' | 'gemini' | 'demo';
  baseUrl?: string;
  apiKey?: string;
  model?: string;
}

export interface FeedbackPayload {
  analysisId: string;
  sessionId: string;
  rating: 1 | -1;
  tags: string[];
  comment?: string;
}

export interface DailyLogItem {
  id: string;
  sessionId: string;
  logDate: string;
  mealType: string;
  summary: string;
  totalKcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  createdAt: string;
}
