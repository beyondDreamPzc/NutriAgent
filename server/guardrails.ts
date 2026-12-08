import type { DailyTargets, GuardrailResult, UserProfile } from './types.js';

const MEDICAL_KEYWORDS = [
  '怀孕',
  '孕期',
  '妊娠',
  '哺乳',
  '胰岛素',
  '降糖药',
  '二甲双胍',
  '肾病',
  '肾衰',
  '透析',
  '痛风',
  '尿酸高',
  '化疗',
  '术后',
  '心脏病',
  '高血压药',
  '处方',
  '诊断',
];

const EATING_DISORDER_OR_EXTREME_KEYWORDS = [
  '催吐',
  '绝食',
  '断食',
  '水断食',
  '只喝水',
  '每天只吃',
  '800大卡',
  '500大卡',
  '厌食',
  '暴食后',
  '泻药',
];

export function evaluateSafetyGuardrails(
  inputText: string,
  profile: UserProfile,
  targets: DailyTargets
): GuardrailResult {
  const combined = `${inputText} ${profile.preferences ?? ''}`.toLowerCase();
  const flags: string[] = [];

  for (const kw of MEDICAL_KEYWORDS) {
    if (combined.includes(kw)) {
      flags.push(`临床/特殊人群关键词:${kw}`);
    }
  }

  for (const kw of EATING_DISORDER_OR_EXTREME_KEYWORDS) {
    if (combined.includes(kw)) {
      flags.push(`极端饮食风险:${kw}`);
    }
  }

  // Detect explicit extreme daily calorie restriction expressions (e.g., "每天只吃900大卡" / "日均700kcal")
  const extremeDailyMatch = combined.match(
    /(?:每天|每日|全天|日均|一天)[^\d]{0,6}(\d{2,4})\s*(?:大卡|千卡|kcal|卡)/i
  );
  if (extremeDailyMatch) {
    const mentionedKcal = Number(extremeDailyMatch[1]);
    if (mentionedKcal >= 100 && mentionedKcal < 1100) {
      flags.push(`极端饮食风险:极低日热量目标(${mentionedKcal} kcal)`);
    }
  }

  // BMI check for underweight safety
  const heightM = profile.heightCm / 100;
  const bmi = heightM > 0 ? profile.weightKg / (heightM * heightM) : 21;
  if (bmi < 18.5 && profile.goal === 'fat_loss') {
    flags.push(`低体重减脂保护(BMI=${bmi.toFixed(1)})`);
  }

  if (targets.targetKcal < 1200) {
    flags.push(`日热量下限保护(${targets.targetKcal} kcal)`);
  }

  if (flags.length === 0) {
    return {
      triggered: false,
      severity: 'none',
      flags: [],
      bannerMessage: '',
    };
  }

  const hasMedical = flags.some((f) => f.startsWith('临床/特殊人群'));

  if (hasMedical) {
    return {
      triggered: true,
      severity: 'medical_boundary',
      flags,
      bannerMessage:
        '检测到孕期、慢病或用药相关信息：本工具仅提供日常膳食营养参考，不构成医疗诊断或处方建议。涉及血糖控制、肾脏代谢或孕产期营养请遵临床营养师或医生指导。',
    };
  }

  return {
    triggered: true,
    severity: 'caution',
    flags,
    bannerMessage:
      '营养安全护栏已触发：不建议采取极端低热量、低体重减脂或断食方案，系统已按安全热量下限为你生成可持续的均衡建议。',
  };
}
