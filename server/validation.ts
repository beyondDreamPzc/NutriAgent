import type { ActivityLevel, DiningScenario, GenderType, GoalType, UserProfile } from './types.js';

const VALID_GENDERS = new Set<GenderType>(['female', 'male']);
const VALID_ACTIVITIES = new Set<ActivityLevel>(['sedentary', 'light', 'moderate', 'active']);
const VALID_GOALS = new Set<GoalType>(['fat_loss', 'muscle_gain', 'blood_sugar', 'balanced']);
const VALID_MEAL_TYPES = new Set(['breakfast', 'lunch', 'dinner', 'snack'] as const);
const VALID_SCENARIOS = new Set<DiningScenario>(['takeout', 'canteen', 'convenience', 'home_cook']);

export function formatLocalDate(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function toFiniteNumber(
  value: unknown,
  fallback: number,
  min = 0,
  max = 100000
): number {
  let num: number;
  if (typeof value === 'number') {
    num = value;
  } else if (typeof value === 'string') {
    const cleaned = value.trim().replace(/[^\d.-]/g, '');
    num = cleaned ? Number(cleaned) : Number.NaN;
  } else {
    num = Number.NaN;
  }

  if (!Number.isFinite(num)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, num));
}

export function sanitizeUserProfile(raw: unknown): UserProfile | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;

  const gender = VALID_GENDERS.has(obj.gender as GenderType)
    ? (obj.gender as GenderType)
    : 'female';
  const activity = VALID_ACTIVITIES.has(obj.activity as ActivityLevel)
    ? (obj.activity as ActivityLevel)
    : 'light';
  const goal = VALID_GOALS.has(obj.goal as GoalType) ? (obj.goal as GoalType) : 'fat_loss';

  const age = Math.round(toFiniteNumber(obj.age, 25, 14, 90));
  const heightCm = Math.round(toFiniteNumber(obj.heightCm, 165, 120, 230));
  const weightKg = Math.round(toFiniteNumber(obj.weightKg, 60, 30, 220) * 10) / 10;
  const preferences =
    typeof obj.preferences === 'string' ? obj.preferences.trim().slice(0, 300) : '';

  return {
    gender,
    age,
    heightCm,
    weightKg,
    activity,
    goal,
    preferences,
  };
}

export function sanitizeMealType(
  raw: unknown
): 'breakfast' | 'lunch' | 'dinner' | 'snack' | undefined {
  if (typeof raw !== 'string') return undefined;
  return VALID_MEAL_TYPES.has(raw as 'breakfast' | 'lunch' | 'dinner' | 'snack')
    ? (raw as 'breakfast' | 'lunch' | 'dinner' | 'snack')
    : undefined;
}

export function sanitizeScenario(raw: unknown): DiningScenario | null {
  if (typeof raw !== 'string') return null;
  return VALID_SCENARIOS.has(raw as DiningScenario) ? (raw as DiningScenario) : null;
}

export function sanitizeSessionId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().slice(0, 80);
  if (!trimmed || !/^[a-zA-Z0-9_-]+$/.test(trimmed)) {
    return null;
  }
  return trimmed;
}

export function sanitizeLogDate(raw: unknown): string {
  if (typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.trim())) {
    return raw.trim();
  }
  return formatLocalDate();
}

export function sanitizeImageDataUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || !raw.trim()) return undefined;
  const trimmed = raw.trim();
  if (trimmed.length > 5 * 1024 * 1024) {
    throw new Error('图片体积过大，请压缩后重新上传');
  }
  if (!/^data:image\/(?:jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i.test(trimmed)) {
    throw new Error('不支持的图片格式，请上传 JPG/PNG/WebP 图片');
  }
  return trimmed;
}

function isPrivateOrLoopbackHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::' ||
    host === '::1' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost')
  ) {
    return true;
  }

  // IPv4 private / loopback / link-local / CGNAT ranges
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [, aStr, bStr] = ipv4Match;
    const a = Number(aStr);
    const b = Number(bStr);
    if (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
    ) {
      return true;
    }
  }

  // IPv6 private / link-local / IPv4-mapped
  if (
    host.startsWith('fc') ||
    host.startsWith('fd') ||
    host.startsWith('fe80:') ||
    host.startsWith('::ffff:')
  ) {
    return true;
  }

  return false;
}

/**
 * Validates client-provided LLM Base URLs to prevent SSRF against internal/loopback hosts.
 */
export function validateClientBaseUrl(rawUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('自定义 Base URL 格式无效，请填写有效的 https:// 接口地址');
  }

  if (parsed.protocol !== 'https:') {
    throw new Error('出于安全限制，自定义模型 Base URL 仅支持 https:// 协议');
  }

  if (parsed.username || parsed.password) {
    throw new Error('Base URL 不允许包含内嵌账号密码');
  }

  if (isPrivateOrLoopbackHost(parsed.hostname)) {
    throw new Error('出于安全限制，不允许将自定义模型地址指向内网或本机地址');
  }

  return parsed.toString().replace(/\/+$/, '');
}
