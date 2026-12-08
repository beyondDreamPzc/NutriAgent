import type {
  AnalyzedFoodItem,
  DailyTargets,
  FoodDbEntry,
  MacroSummary,
  UserProfile,
} from './types.js';

/**
 * Deterministic Chinese daily food & takeout nutrition reference table.
 * Grounded against standard China Food Composition Tables & common chain-restaurant portions.
 */
export const FOOD_DB: FoodDbEntry[] = [
  {
    id: 'rice_bowl',
    name: '白米饭（标准碗）',
    aliases: ['米饭', '白米饭', '大米饭', '一碗饭'],
    servingDesc: '1碗 (约180g熟重)',
    kcal: 210,
    proteinG: 4.5,
    carbsG: 46.5,
    fatG: 0.5,
    fiberG: 0.7,
    sodiumMg: 5,
    giLevel: 'high',
  },
  {
    id: 'brown_rice',
    name: '杂粮饭 / 糙米饭',
    aliases: ['杂粮饭', '糙米饭', '黑米饭', '藜麦饭'],
    servingDesc: '1碗 (约180g熟重)',
    kcal: 195,
    proteinG: 5.4,
    carbsG: 40.0,
    fatG: 1.4,
    fiberG: 3.2,
    sodiumMg: 6,
    giLevel: 'low',
  },
  {
    id: 'huangmenji',
    name: '黄焖鸡米饭（常规份）',
    aliases: ['黄焖鸡', '黄焖鸡米饭'],
    servingDesc: '1份外卖（含汤汁鸡肉土豆+米饭）',
    kcal: 780,
    proteinG: 34.0,
    carbsG: 86.0,
    fatG: 31.0,
    fiberG: 3.5,
    sodiumMg: 1650,
    giLevel: 'high',
    hiddenRisk: '浓稠酱汁含隐形烹调油与较高钠含量，建议少浇汤汁',
  },
  {
    id: 'chicken_leg_rice',
    name: '卤鸡腿饭 / 烧鸡腿饭',
    aliases: ['鸡腿饭', '卤鸡腿饭', '烤鸡腿饭', '大鸡腿饭'],
    servingDesc: '1份盒饭（去皮更佳）',
    kcal: 710,
    proteinG: 32.0,
    carbsG: 82.0,
    fatG: 26.0,
    fiberG: 3.0,
    sodiumMg: 1380,
    giLevel: 'high',
    hiddenRisk: '鸡皮脂肪集中，去皮可减少约110-140千卡',
  },
  {
    id: 'malatang',
    name: '麻辣烫（常规荤素搭配）',
    aliases: ['麻辣烫', '冒菜'],
    servingDesc: '1碗（约550g，含丸子/肉/青菜/少量面）',
    kcal: 640,
    proteinG: 28.0,
    carbsG: 54.0,
    fatG: 34.0,
    fiberG: 5.5,
    sodiumMg: 2100,
    giLevel: 'medium',
    hiddenRisk: '麻酱/红油汤底与加工丸类脂肪、钠含量极高，不喝汤可省约150千卡',
  },
  {
    id: 'beef_noodles',
    name: '红烧/清汤牛肉面',
    aliases: ['牛肉面', '兰州拉面', '牛肉拉面'],
    servingDesc: '1大碗（面约250g熟重+牛肉几片）',
    kcal: 560,
    proteinG: 24.0,
    carbsG: 78.0,
    fatG: 16.0,
    fiberG: 2.8,
    sodiumMg: 1850,
    giLevel: 'high',
    hiddenRisk: '碳水比例偏高、优质蛋白与蔬菜略少，汤底钠高',
  },
  {
    id: 'light_salad',
    name: '轻食鸡胸肉荞麦面/藜麦沙拉',
    aliases: ['轻食', '鸡胸肉沙拉', '轻食沙拉', '减脂餐', '波奇饭'],
    servingDesc: '1份标准盒（含轻油醋汁）',
    kcal: 430,
    proteinG: 34.0,
    carbsG: 42.0,
    fatG: 13.0,
    fiberG: 6.8,
    sodiumMg: 680,
    giLevel: 'low',
    hiddenRisk: '注意千岛酱/凯撒酱热量远高于油醋汁（约差150千卡）',
  },
  {
    id: 'iced_black_tea',
    name: '瓶装冰红茶 / 含糖茶饮',
    aliases: ['冰红茶', '康师傅冰红茶', '绿茶饮料', '甜茶'],
    servingDesc: '1瓶 (500ml)',
    kcal: 205,
    proteinG: 0,
    carbsG: 50.0,
    fatG: 0,
    fiberG: 0,
    sodiumMg: 45,
    giLevel: 'high',
    hiddenRisk: '约含50克游离糖（相当于11块方糖），易引起血糖骤升',
  },
  {
    id: 'milk_tea',
    name: '珍珠奶茶 / 芝士奶盖茶（常规糖）',
    aliases: ['奶茶', '珍珠奶茶', '波霸奶茶', '芝士奶茶', '果茶'],
    servingDesc: '1中杯 (500ml，全糖/七分糖)',
    kcal: 380,
    proteinG: 4.0,
    carbsG: 58.0,
    fatG: 14.0,
    fiberG: 0.5,
    sodiumMg: 110,
    giLevel: 'high',
    hiddenRisk: '糖分与植脂末/奶盖饱和脂肪双高',
  },
  {
    id: 'americano',
    name: '冰美式咖啡（无糖）',
    aliases: ['美式', '冰美式', '黑咖啡', '美式咖啡'],
    servingDesc: '1杯 (400ml)',
    kcal: 12,
    proteinG: 0.6,
    carbsG: 2.0,
    fatG: 0,
    fiberG: 0,
    sodiumMg: 10,
    giLevel: 'low',
  },
  {
    id: 'latte_unsweetened',
    name: '无糖拿铁咖啡（标准杯）',
    aliases: ['拿铁', '冰拿铁', '热拿铁', '生椰拿铁'],
    servingDesc: '1杯 (350ml，全脂奶)',
    kcal: 155,
    proteinG: 8.5,
    carbsG: 13.0,
    fatG: 7.5,
    fiberG: 0,
    sodiumMg: 120,
    giLevel: 'low',
  },
  {
    id: 'boiled_egg',
    name: '水煮鸡蛋 / 茶叶蛋',
    aliases: ['鸡蛋', '水煮蛋', '茶叶蛋', '荷包蛋'],
    servingDesc: '1个 (约55g)',
    kcal: 78,
    proteinG: 6.5,
    carbsG: 0.7,
    fatG: 5.3,
    fiberG: 0,
    sodiumMg: 75,
    giLevel: 'low',
  },
  {
    id: 'chicken_breast',
    name: '即食/水煮鸡胸肉',
    aliases: ['鸡胸肉', '即食鸡胸肉', '烤鸡胸'],
    servingDesc: '1袋 (100g)',
    kcal: 125,
    proteinG: 24.0,
    carbsG: 2.0,
    fatG: 2.2,
    fiberG: 0,
    sodiumMg: 420,
    giLevel: 'low',
  },
  {
    id: 'soy_milk_unsweetened',
    name: '无糖纯豆浆',
    aliases: ['豆浆', '无糖豆浆', '热豆浆'],
    servingDesc: '1杯 (300ml)',
    kcal: 95,
    proteinG: 8.5,
    carbsG: 6.0,
    fatG: 3.8,
    fiberG: 1.5,
    sodiumMg: 25,
    giLevel: 'low',
  },
  {
    id: 'meat_bun',
    name: '鲜肉大包',
    aliases: ['肉包', '包子', '鲜肉包', '鲜肉包子', '叉烧包'],
    servingDesc: '1个 (约100g)',
    kcal: 245,
    proteinG: 8.5,
    carbsG: 34.0,
    fatG: 8.2,
    fiberG: 1.5,
    sodiumMg: 410,
    giLevel: 'high',
  },
  {
    id: 'jianbing',
    name: '煎饼果子（加蛋+薄脆）',
    aliases: ['煎饼果子', '杂粮煎饼', '煎饼'],
    servingDesc: '1套 (约260g)',
    kcal: 510,
    proteinG: 15.0,
    carbsG: 62.0,
    fatG: 22.0,
    fiberG: 3.0,
    sodiumMg: 980,
    giLevel: 'medium',
    hiddenRisk: '薄脆油炸且面酱偏咸，不加薄脆可减约120千卡',
  },
  {
    id: 'dumplings',
    name: '猪肉白菜水饺',
    aliases: ['水饺', '饺子', '馄饨'],
    servingDesc: '12个 (约240g)',
    kcal: 520,
    proteinG: 20.0,
    carbsG: 60.0,
    fatG: 22.0,
    fiberG: 2.4,
    sodiumMg: 920,
    giLevel: 'medium',
  },
  {
    id: 'pork_knuckle_rice',
    name: '隆江猪脚饭',
    aliases: ['猪脚饭', '隆江猪脚饭', '卤肉饭'],
    servingDesc: '1份标准外卖',
    kcal: 890,
    proteinG: 29.0,
    carbsG: 90.0,
    fatG: 46.0,
    fiberG: 2.2,
    sodiumMg: 1750,
    giLevel: 'high',
    hiddenRisk: '肥肉与卤汁饱和脂肪极高，单顿接近全天脂肪上限',
  },
  {
    id: 'sweet_potato',
    name: '蒸/烤红薯（中等大小）',
    aliases: ['红薯', '地瓜', '烤红薯', '紫薯'],
    servingDesc: '1个 (约200g)',
    kcal: 190,
    proteinG: 2.6,
    carbsG: 44.0,
    fatG: 0.4,
    fiberG: 5.2,
    sodiumMg: 40,
    giLevel: 'medium',
  },
  {
    id: 'corn_cob',
    name: '鲜煮甜玉米',
    aliases: ['玉米', '甜玉米', '糯玉米'],
    servingDesc: '1根 (可食部约160g)',
    kcal: 175,
    proteinG: 5.2,
    carbsG: 36.0,
    fatG: 1.8,
    fiberG: 4.2,
    sodiumMg: 12,
    giLevel: 'medium',
  },
  {
    id: 'plain_yogurt',
    name: '无糖希腊/原味酸奶',
    aliases: ['酸奶', '无糖酸奶', '希腊酸奶', '老酸奶'],
    servingDesc: '1杯 (150g)',
    kcal: 115,
    proteinG: 9.0,
    carbsG: 9.5,
    fatG: 4.5,
    fiberG: 0,
    sodiumMg: 75,
    giLevel: 'low',
  },
  {
    id: 'stir_fry_veg',
    name: '清炒时蔬（餐厅外卖份）',
    aliases: ['炒青菜', '清炒时蔬', '油麦菜', '西兰花', '青菜'],
    servingDesc: '1份 (约200g)',
    kcal: 145,
    proteinG: 4.2,
    carbsG: 10.0,
    fatG: 9.8,
    fiberG: 4.6,
    sodiumMg: 620,
    giLevel: 'low',
    hiddenRisk: '餐馆炒菜普遍用油较多，实际脂肪来自明油',
  },
  {
    id: 'tomato_egg_rice',
    name: '番茄炒蛋盖浇饭',
    aliases: ['番茄炒蛋饭', '西红柿炒鸡蛋饭', '盖浇饭'],
    servingDesc: '1份',
    kcal: 640,
    proteinG: 19.0,
    carbsG: 92.0,
    fatG: 21.0,
    fiberG: 3.0,
    sodiumMg: 1150,
    giLevel: 'high',
    hiddenRisk: '番茄炒蛋外食通常额外加糖和宽油，建议搭配一份瘦肉或豆制品补蛋白',
  },
  {
    id: 'oats_milk',
    name: '纯燕麦片冲牛奶',
    aliases: ['燕麦', '麦片', '燕麦牛奶'],
    servingDesc: '燕麦40g + 牛奶250ml',
    kcal: 295,
    proteinG: 13.5,
    carbsG: 40.0,
    fatG: 8.8,
    fiberG: 4.5,
    sodiumMg: 135,
    giLevel: 'low',
  },
  {
    id: 'onigiri',
    name: '便利店金枪鱼/三文鱼饭团',
    aliases: ['饭团', '便利店饭团', '三角饭团'],
    servingDesc: '1个 (约115g)',
    kcal: 205,
    proteinG: 5.5,
    carbsG: 39.0,
    fatG: 2.8,
    fiberG: 0.9,
    sodiumMg: 480,
    giLevel: 'high',
  },
  {
    id: 'boiled_shrimp',
    name: '白灼虾 / 清蒸鱼',
    aliases: ['白灼虾', '基围虾', '清蒸鱼', '虾仁'],
    servingDesc: '150g可食部',
    kcal: 150,
    proteinG: 29.0,
    carbsG: 1.5,
    fatG: 2.5,
    fiberG: 0,
    sodiumMg: 360,
    giLevel: 'low',
  },
  {
    id: 'fried_chicken',
    name: '炸鸡排 / 麦辣鸡腿堡套餐',
    aliases: ['炸鸡', '汉堡', '鸡排', '薯条', '炸鸡腿'],
    servingDesc: '1份常规快餐主食',
    kcal: 680,
    proteinG: 27.0,
    carbsG: 56.0,
    fatG: 38.0,
    fiberG: 2.5,
    sodiumMg: 1450,
    giLevel: 'high',
    hiddenRisk: '高油脂裹粉油炸，反式与饱和脂肪偏高',
  },
  {
    id: 'apple_banana',
    name: '中等水果（苹果/香蕉）',
    aliases: ['苹果', '香蕉', '橙子', '梨'],
    servingDesc: '1个 (约150g可食部)',
    kcal: 90,
    proteinG: 0.8,
    carbsG: 22.0,
    fatG: 0.3,
    fiberG: 3.2,
    sodiumMg: 2,
    giLevel: 'low',
  },
];

const ACTIVITY_FACTOR: Record<UserProfile['activity'], number> = {
  sedentary: 1.2,
  light: 1.375,
  moderate: 1.55,
  active: 1.725,
};

/**
 * Deterministic Mifflin-St Jeor BMR & TDEE calculation with safe caloric floors.
 */
export function calculateUserTargets(profile: UserProfile): DailyTargets {
  const base = 10 * profile.weightKg + 6.25 * profile.heightCm - 5 * profile.age;
  const bmr = Math.round(profile.gender === 'male' ? base + 5 : base - 161);
  const tdee = Math.round(bmr * (ACTIVITY_FACTOR[profile.activity] ?? 1.375));

  const safeFloor = profile.gender === 'male' ? 1450 : 1200;
  const heightM = profile.heightCm / 100;
  const bmi = heightM > 0 ? profile.weightKg / (heightM * heightM) : 21;

  let targetKcal = Math.max(safeFloor, tdee);
  let proteinRatio = 0.22;
  let fatRatio = 0.27;
  let fiberG = 25;
  let formulaNote =
    tdee < safeFloor
      ? `均衡膳食目标（已应用安全热量下限 ${safeFloor} kcal）`
      : '均衡膳食目标（维持当前体重与能量）';

  if (profile.goal === 'fat_loss') {
    if (bmi < 18.5) {
      targetKcal = Math.max(safeFloor, tdee);
      proteinRatio = 0.25;
      fatRatio = 0.27;
      fiberG = 26;
      formulaNote = `当前 BMI ${bmi.toFixed(1)} 偏低，已暂停减脂缺口并按维持热量（${targetKcal} kcal）保护代谢`;
    } else {
      targetKcal = Math.max(safeFloor, tdee - 400);
      proteinRatio = 0.28;
      fatRatio = 0.26;
      fiberG = 28;
      formulaNote = `温和减脂缺口（TDEE ${tdee} - 400 kcal，安全下限 ${safeFloor} kcal）`;
    }
  } else if (profile.goal === 'muscle_gain') {
    targetKcal = Math.max(safeFloor, tdee + 280);
    proteinRatio = 0.28;
    fatRatio = 0.25;
    fiberG = 26;
    formulaNote = `瘦体重增肌盈余（TDEE ${tdee} + 280 kcal）`;
  } else if (profile.goal === 'blood_sugar') {
    targetKcal = Math.max(safeFloor, tdee - 150);
    proteinRatio = 0.25;
    fatRatio = 0.30;
    fiberG = 32;
    formulaNote = '稳糖低 GI 配比（提高膳食纤维与优质蛋白占比，控制精制碳水）';
  }

  const proteinG = Math.round((targetKcal * proteinRatio) / 4);
  const fatG = Math.round((targetKcal * fatRatio) / 9);
  const carbsG = Math.max(60, Math.round((targetKcal - proteinG * 4 - fatG * 9) / 4));

  return {
    bmr,
    tdee,
    targetKcal,
    proteinG,
    carbsG,
    fatG,
    fiberG,
    sodiumLimitMg: 2000,
    formulaNote,
  };
}

export interface MatchedFoodWithQuantity {
  entry: FoodDbEntry;
  multiplier: number;
  matchedTerm: string;
}

const CN_NUM_MAP: Record<string, number> = {
  半: 0.5,
  一: 1,
  两: 2,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
};

function parseQuantityNumber(token: string): number | null {
  if (token in CN_NUM_MAP) return CN_NUM_MAP[token];
  const parsed = Number(token);
  if (Number.isFinite(parsed) && parsed > 0) {
    return parsed;
  }
  return null;
}

function detectMultiplierAroundSpan(text: string, start: number, end: number): number {
  const units = '(?:个|碗|份|杯|瓶|袋|根|片|套|只|盒|颗|小碗|大碗|小份|大份)';
  const after = text.slice(end, end + 8);
  const afterMatch = after.match(
    new RegExp(`^[子]?\\s*(半|[一两二三四五六]|\\d+(?:\\.\\d+)?)\\s*${units}`)
  );
  if (afterMatch) {
    const qty = parseQuantityNumber(afterMatch[1]);
    if (qty !== null) return Math.min(6, Math.max(0.25, qty));
  }

  const before = text.slice(Math.max(0, start - 8), start);
  const beforeMatch = before.match(
    new RegExp(`(半|[一两二三四五六]|\\d+(?:\\.\\d+)?)\\s*${units}\\s*$`)
  );
  if (beforeMatch) {
    const qty = parseQuantityNumber(beforeMatch[1]);
    if (qty !== null) return Math.min(6, Math.max(0.25, qty));
  }

  if (/^\s*小份/.test(after) || /小份\s*$/.test(before)) return 0.8;
  if (/^\s*大份/.test(after) || /大份\s*$/.test(before)) return 1.25;

  return 1;
}

/**
 * Deterministic nutrition database lookup by dish name / text query,
 * with non-overlapping longest-span matching and adjacent quantity parsing.
 */
export function lookupFoodDatabaseWithQuantities(queryText: string): MatchedFoodWithQuantity[] {
  const normalized = queryText.toLowerCase().trim();
  if (!normalized) return [];

  interface SpanCandidate {
    entry: FoodDbEntry;
    start: number;
    end: number;
    length: number;
    matchedTerm: string;
  }

  const candidates: SpanCandidate[] = [];
  for (const entry of FOOD_DB) {
    let bestSpan: { start: number; end: number; length: number; matchedTerm: string } | null = null;
    for (const term of [entry.name, ...entry.aliases]) {
      const t = term.toLowerCase();
      const idx = normalized.indexOf(t);
      if (idx !== -1) {
        if (!bestSpan || t.length > bestSpan.length) {
          bestSpan = { start: idx, end: idx + t.length, length: t.length, matchedTerm: term };
        }
      }
    }
    if (bestSpan) {
      candidates.push({ entry, ...bestSpan });
    }
  }

  candidates.sort((a, b) => b.length - a.length || a.start - b.start);

  const accepted: SpanCandidate[] = [];
  for (const cand of candidates) {
    const overlaps = accepted.some((acc) => !(cand.end <= acc.start || cand.start >= acc.end));
    if (!overlaps) {
      accepted.push(cand);
    }
  }

  accepted.sort((a, b) => a.start - b.start);
  return accepted.map((c) => ({
    entry: c.entry,
    multiplier: detectMultiplierAroundSpan(normalized, c.start, c.end),
    matchedTerm: c.matchedTerm,
  }));
}

/**
 * Deterministic nutrition database lookup by dish name / text query.
 * Uses longest non-overlapping span matching so composite dishes (e.g. "黄焖鸡米饭")
 * do not double-count base ingredients (e.g. "米饭").
 */
export function lookupFoodDatabase(queryText: string): FoodDbEntry[] {
  return lookupFoodDatabaseWithQuantities(queryText).map((m) => m.entry);
}

/**
 * Finds the best matching DB reference for a single food item name.
 * Prioritizes exact match > longest alias contained inside itemName > tightest reverse match,
 * preventing short names like "米饭" or "鸡蛋" from falsely matching composite dishes like "黄焖鸡米饭".
 */
export function findBestDbEntry(itemName: string): FoodDbEntry | undefined {
  const normalized = itemName
    .toLowerCase()
    .replace(/[（(][^）)]*[）)]/g, '')
    .trim();
  if (!normalized) return undefined;

  let best: FoodDbEntry | undefined;
  let bestScore = -1;

  for (const entry of FOOD_DB) {
    const cleanName = entry.name.toLowerCase().replace(/[（(][^）)]*[）)]/g, '').trim();
    const terms = [cleanName, ...entry.aliases.map((a) => a.toLowerCase())];

    for (const term of terms) {
      if (!term) continue;
      let score = -1;

      if (normalized === term) {
        score = 1000 + term.length;
      } else if (normalized.includes(term)) {
        // Prefer the longest specific term contained in itemName (e.g. "黄焖鸡米饭" over "米饭")
        score = 500 + term.length * 10;
      } else if (normalized.length >= 2 && term.includes(normalized)) {
        // Only allow reverse containment when itemName covers a meaningful fraction of the alias
        const coverage = normalized.length / term.length;
        if (coverage >= 0.5) {
          score = 200 + Math.round(coverage * 100);
        }
      }

      if (score > bestScore) {
        bestScore = score;
        best = entry;
      }
    }
  }

  return best;
}

/**
 * Deterministic summation of macro nutrients and caloric share percentages.
 */
export function aggregateMealTotals(items: AnalyzedFoodItem[]): MacroSummary {
  const totals = items.reduce(
    (acc, item) => {
      acc.kcal += Number(item.kcal) || 0;
      acc.proteinG += Number(item.proteinG) || 0;
      acc.carbsG += Number(item.carbsG) || 0;
      acc.fatG += Number(item.fatG) || 0;
      acc.fiberG += Number(item.fiberG) || 0;
      acc.sodiumMg += Number(item.sodiumMg) || 0;
      return acc;
    },
    { kcal: 0, proteinG: 0, carbsG: 0, fatG: 0, fiberG: 0, sodiumMg: 0 }
  );

  const totalKcal = Math.round(totals.kcal);
  const macroKcal = totals.proteinG * 4 + totals.carbsG * 4 + totals.fatG * 9;
  const denom = macroKcal > 0 ? macroKcal : 1;

  const proteinPct = Math.round(((totals.proteinG * 4) / denom) * 100);
  const carbsPct = Math.round(((totals.carbsG * 4) / denom) * 100);
  const fatPct = Math.max(0, 100 - proteinPct - carbsPct);

  return {
    totalKcal,
    proteinG: Math.round(totals.proteinG * 10) / 10,
    carbsG: Math.round(totals.carbsG * 10) / 10,
    fatG: Math.round(totals.fatG * 10) / 10,
    fiberG: Math.round(totals.fiberG * 10) / 10,
    sodiumMg: Math.round(totals.sodiumMg),
    proteinPct,
    carbsPct,
    fatPct,
  };
}

/**
 * Deterministic scoring for meal balance relative to user goal.
 */
export function computeMealScore(
  summary: MacroSummary,
  targets: DailyTargets,
  goal: UserProfile['goal']
): number {
  let score = 78;

  // Protein density bonus/penalty (ideal >= 18g per main meal or >= 20% energy)
  if (summary.proteinPct >= 22) score += 8;
  else if (summary.proteinPct < 14 && summary.totalKcal > 350) score -= 10;

  // Fiber check
  if (summary.fiberG >= 6) score += 6;
  else if (summary.fiberG < 2.5 && summary.totalKcal > 400) score -= 6;

  // Sodium alert
  if (summary.sodiumMg > 1400) score -= 9;
  else if (summary.sodiumMg > 950) score -= 4;

  // Fat excess for fat_loss
  if (goal === 'fat_loss' && summary.fatPct > 38) score -= 8;
  if (goal === 'blood_sugar' && summary.carbsPct > 58) score -= 10;

  // Single meal calorie overload (> 55% of daily target)
  if (summary.totalKcal > targets.targetKcal * 0.55) score -= 8;

  return Math.max(35, Math.min(98, Math.round(score)));
}
