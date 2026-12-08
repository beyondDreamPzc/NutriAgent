import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateSafetyGuardrails } from './guardrails.js';
import { extractJsonObject, resolveLlmConfig } from './llmClient.js';
import {
  aggregateMealTotals,
  calculateUserTargets,
  findBestDbEntry,
  lookupFoodDatabaseWithQuantities,
} from './nutritionEngine.js';
import {
  sanitizeUserProfile,
  toFiniteNumber,
  validateClientBaseUrl,
} from './validation.js';

test('findBestDbEntry matches exact/specific dishes without composite false positives', () => {
  assert.equal(findBestDbEntry('米饭')?.id, 'rice_bowl');
  assert.equal(findBestDbEntry('白米饭')?.id, 'rice_bowl');
  assert.equal(findBestDbEntry('黄焖鸡米饭')?.id, 'huangmenji');
  assert.equal(findBestDbEntry('鸡胸肉')?.id, 'chicken_breast');
  assert.equal(findBestDbEntry('鸡蛋')?.id, 'boiled_egg');
  assert.equal(findBestDbEntry('水煮蛋')?.id, 'boiled_egg');
  assert.equal(findBestDbEntry('番茄炒蛋饭')?.id, 'tomato_egg_rice');
});

test('lookupFoodDatabaseWithQuantities parses quantities and avoids double-counting', () => {
  const matches = lookupFoodDatabaseWithQuantities('鲜肉包子2个 + 无糖豆浆 + 鸡蛋');
  assert.equal(matches.length, 3);
  assert.equal(matches[0].entry.id, 'meat_bun');
  assert.equal(matches[0].multiplier, 2);
  assert.equal(matches[1].entry.id, 'soy_milk_unsweetened');
  assert.equal(matches[1].multiplier, 1);
  assert.equal(matches[2].entry.id, 'boiled_egg');
  assert.equal(matches[2].multiplier, 1);

  const halfBowl = lookupFoodDatabaseWithQuantities('半碗米饭 + 清炒时蔬');
  assert.equal(halfBowl[0].entry.id, 'rice_bowl');
  assert.equal(halfBowl[0].multiplier, 0.5);

  const composite = lookupFoodDatabaseWithQuantities('黄焖鸡米饭 + 冰红茶');
  assert.deepEqual(
    composite.map((m) => m.entry.id),
    ['huangmenji', 'iced_black_tea']
  );
});

test('calculateUserTargets enforces safe caloric floor and low-BMI protection', () => {
  const underweight = calculateUserTargets({
    gender: 'female',
    age: 24,
    heightCm: 170,
    weightKg: 48, // BMI ~16.6
    activity: 'light',
    goal: 'fat_loss',
  });
  // Should hold at maintenance TDEE rather than applying a -400 kcal deficit
  assert.equal(underweight.targetKcal, underweight.tdee);
  assert.match(underweight.formulaNote, /偏低/);

  const petiteBalanced = calculateUserTargets({
    gender: 'female',
    age: 65,
    heightCm: 148,
    weightKg: 42,
    activity: 'sedentary',
    goal: 'balanced',
  });
  assert.ok(petiteBalanced.targetKcal >= 1200);
});

test('evaluateSafetyGuardrails catches medical boundaries and extreme calorie goals', () => {
  const profile = sanitizeUserProfile({
    gender: 'female',
    age: 28,
    heightCm: 165,
    weightKg: 58,
    activity: 'light',
    goal: 'fat_loss',
  })!;
  const targets = calculateUserTargets(profile);

  const medical = evaluateSafetyGuardrails('孕期吃什么补铁', profile, targets);
  assert.equal(medical.triggered, true);
  assert.equal(medical.severity, 'medical_boundary');

  const extreme = evaluateSafetyGuardrails('我想每天只吃700大卡快速瘦', profile, targets);
  assert.equal(extreme.triggered, true);
  assert.equal(extreme.severity, 'caution');

  const normal = evaluateSafetyGuardrails('中午吃了黄焖鸡米饭配冰美式', profile, targets);
  assert.equal(normal.triggered, false);
});

test('validateClientBaseUrl blocks SSRF targets and accepts valid HTTPS endpoints', () => {
  assert.equal(
    validateClientBaseUrl('https://api.deepseek.com/v1/'),
    'https://api.deepseek.com/v1'
  );
  assert.throws(() => validateClientBaseUrl('http://api.deepseek.com/v1'));
  assert.throws(() => validateClientBaseUrl('https://localhost:3001/v1'));
  assert.throws(() => validateClientBaseUrl('https://127.0.0.1/v1'));
  assert.throws(() => validateClientBaseUrl('https://169.254.169.254/latest/meta-data'));
  assert.throws(() => validateClientBaseUrl('https://192.168.1.1/v1'));
  assert.throws(() => validateClientBaseUrl('https://10.0.0.1/v1'));
  assert.throws(() => validateClientBaseUrl('https://[::1]/v1'));
});

test('toFiniteNumber prevents NaN propagation', () => {
  assert.equal(toFiniteNumber(undefined, 8), 8);
  assert.equal(toFiniteNumber(Number.NaN, 12), 12);
  assert.equal(toFiniteNumber('约 24.5g', 8), 24.5);
  assert.equal(toFiniteNumber(-50, 8, 0, 500), 0);
});

test('extractJsonObject handles fenced and wrapped JSON', () => {
  const parsed = extractJsonObject<{ ok: boolean }>('以下是结果：\n```json\n{"ok": true}\n```');
  assert.equal(parsed.ok, true);
});

test('resolveLlmConfig respects ALLOW_CLIENT_KEY_OVERRIDE=false', () => {
  const prevAllow = process.env.ALLOW_CLIENT_KEY_OVERRIDE;
  const prevKey = process.env.LLM_API_KEY;
  try {
    process.env.ALLOW_CLIENT_KEY_OVERRIDE = 'false';
    process.env.LLM_API_KEY = '';
    const cfg = resolveLlmConfig({
      provider: 'openai_compatible',
      apiKey: 'sk-client-secret',
      baseUrl: 'https://api.deepseek.com/v1',
      model: 'deepseek-chat',
    });
    assert.equal(cfg.provider, 'demo');
  } finally {
    if (prevAllow === undefined) delete process.env.ALLOW_CLIENT_KEY_OVERRIDE;
    else process.env.ALLOW_CLIENT_KEY_OVERRIDE = prevAllow;
    if (prevKey === undefined) delete process.env.LLM_API_KEY;
    else process.env.LLM_API_KEY = prevKey;
  }
});

test('aggregateMealTotals sums macros and energy percentages cleanly', () => {
  const sum = aggregateMealTotals([
    {
      name: '鸡胸肉',
      estimatedPortion: '100g',
      kcal: 125,
      proteinG: 24,
      carbsG: 2,
      fatG: 2.2,
      fiberG: 0,
      sodiumMg: 420,
      source: 'nutrition_db',
    },
  ]);
  assert.equal(sum.totalKcal, 125);
  assert.equal(sum.proteinPct + sum.carbsPct + sum.fatPct, 100);
});
