import { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, Flame, SlidersHorizontal, Target } from 'lucide-react';
import type { ActivityLevel, DailyTargets, GoalType, UserProfile } from '../types';

interface NumericInputProps {
  id: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onCommit: (next: number) => void;
}

function NumericInput({ id, value, min, max, step, onCommit }: NumericInputProps) {
  const [text, setText] = useState(() => String(value));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setText(String(value));
    }
  }, [value, focused]);

  function handleChange(raw: string) {
    setText(raw);
    if (raw.trim() === '') return;
    const num = Number(raw);
    if (!Number.isNaN(num) && num >= min && num <= max) {
      onCommit(num);
    }
  }

  function handleBlur() {
    setFocused(false);
    const num = Number(text);
    const next =
      text.trim() === '' || Number.isNaN(num)
        ? value
        : Math.min(max, Math.max(min, num));
    setText(String(next));
    if (next !== value) {
      onCommit(next);
    }
  }

  return (
    <input
      id={id}
      type="number"
      inputMode="decimal"
      min={min}
      max={max}
      step={step}
      value={text}
      onFocus={() => setFocused(true)}
      onChange={(e) => handleChange(e.target.value)}
      onBlur={handleBlur}
      className="w-full rounded-xl border border-[var(--border-subtle)] bg-white px-2.5 py-2 text-sm tabular-nums"
    />
  );
}

interface ProfileBarProps {
  profile: UserProfile;
  targets: DailyTargets | null;
  onChange: (next: UserProfile) => void;
}

const GOALS: Array<{ value: GoalType; label: string; sub: string }> = [
  { value: 'fat_loss', label: '科学减脂', sub: '温和热量缺口' },
  { value: 'muscle_gain', label: '增肌塑形', sub: '高蛋白盈余' },
  { value: 'blood_sugar', label: '稳糖控GI', sub: '高纤维低升糖' },
  { value: 'balanced', label: '日常均衡', sub: '维持精力状态' },
];

const ACTIVITIES: Array<{ value: ActivityLevel; label: string }> = [
  { value: 'sedentary', label: '久坐办公 (少运动)' },
  { value: 'light', label: '轻度活动 (每周1-3次)' },
  { value: 'moderate', label: '中等运动 (每周3-5次)' },
  { value: 'active', label: '高强度训练 (每周6次+)' },
];

export function ProfileBar({ profile, targets, onChange }: ProfileBarProps) {
  const [expanded, setExpanded] = useState(false);

  const currentGoalLabel = GOALS.find((g) => g.value === profile.goal)?.label ?? '科学减脂';
  const heightM = profile.heightCm / 100;
  const bmi = heightM > 0 ? profile.weightKg / (heightM * heightM) : 0;

  return (
    <section
      aria-label="个人营养目标档案"
      className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--bg-subtle)] text-[var(--color-primary)]">
            <Target className="h-5 w-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold text-[var(--text-primary)]">
                当前目标：{currentGoalLabel}
              </span>
              <span className="rounded-full bg-[var(--bg-subtle)] px-2.5 py-0.5 text-xs font-medium text-[var(--color-primary)] tabular-nums">
                {profile.gender === 'female' ? '女' : '男'} · {profile.age}岁 · {profile.heightCm}cm ·{' '}
                {profile.weightKg}kg{bmi > 0 ? ` · BMI ${bmi.toFixed(1)}` : ''}
              </span>
            </div>
            {targets && (
              <p className="mt-0.5 text-xs text-[var(--text-secondary)] tabular-nums">
                每日推荐 <strong className="text-[var(--text-primary)]">{targets.targetKcal} kcal</strong>
                {' · '}蛋白 {targets.proteinG}g {' · '}碳水 {targets.carbsG}g {' · '}脂肪 {targets.fatG}g
              </p>
            )}
          </div>
        </div>

        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] transition hover:bg-[var(--bg-subtle)]"
        >
          <SlidersHorizontal className="h-3.5 w-3.5" />
          <span>{expanded ? '收起档案' : '调整身体档案'}</span>
          {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
        </button>
      </div>

      {expanded && (
        <div className="mt-4 border-t border-[var(--border-subtle)] pt-4 space-y-4">
          <div>
            <span className="block text-xs font-medium text-[var(--text-secondary)] mb-2">
              选择核心健康目标
            </span>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {GOALS.map((g) => {
                const active = profile.goal === g.value;
                return (
                  <button
                    key={g.value}
                    type="button"
                    onClick={() => onChange({ ...profile, goal: g.value })}
                    className={`rounded-xl border p-2.5 text-left transition ${
                      active
                        ? 'border-[var(--color-primary)] bg-emerald-50/70 text-[var(--color-primary)]'
                        : 'border-[var(--border-subtle)] bg-white hover:bg-[var(--bg-subtle)]'
                    }`}
                  >
                    <div className="text-xs font-semibold">{g.label}</div>
                    <div className="mt-0.5 text-[11px] text-[var(--text-secondary)]">{g.sub}</div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <div>
              <label htmlFor="profile-gender" className="block text-xs text-[var(--text-secondary)] mb-1">
                性别
              </label>
              <select
                id="profile-gender"
                value={profile.gender}
                onChange={(e) =>
                  onChange({ ...profile, gender: e.target.value as UserProfile['gender'] })
                }
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-white px-2.5 py-2 text-sm"
              >
                <option value="female">女生</option>
                <option value="male">男生</option>
              </select>
            </div>

            <div>
              <label htmlFor="profile-age" className="block text-xs text-[var(--text-secondary)] mb-1">
                年龄
              </label>
              <NumericInput
                id="profile-age"
                min={14}
                max={90}
                value={profile.age}
                onCommit={(age) => onChange({ ...profile, age })}
              />
            </div>

            <div>
              <label htmlFor="profile-height" className="block text-xs text-[var(--text-secondary)] mb-1">
                身高 (cm)
              </label>
              <NumericInput
                id="profile-height"
                min={130}
                max={220}
                value={profile.heightCm}
                onCommit={(heightCm) => onChange({ ...profile, heightCm })}
              />
            </div>

            <div>
              <label htmlFor="profile-weight" className="block text-xs text-[var(--text-secondary)] mb-1">
                体重 (kg)
              </label>
              <NumericInput
                id="profile-weight"
                min={35}
                max={200}
                step={0.5}
                value={profile.weightKg}
                onCommit={(weightKg) => onChange({ ...profile, weightKg })}
              />
            </div>

            <div className="col-span-2 sm:col-span-1">
              <label htmlFor="profile-activity" className="block text-xs text-[var(--text-secondary)] mb-1">
                日常活动量
              </label>
              <select
                id="profile-activity"
                value={profile.activity}
                onChange={(e) =>
                  onChange({ ...profile, activity: e.target.value as UserProfile['activity'] })
                }
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-white px-2.5 py-2 text-sm"
              >
                {ACTIVITIES.map((a) => (
                  <option key={a.value} value={a.value}>
                    {a.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="profile-pref" className="block text-xs text-[var(--text-secondary)] mb-1">
              饮食偏好 / 忌口或特殊说明（可选）
            </label>
            <input
              id="profile-pref"
              type="text"
              placeholder="例如：乳糖不耐、不吃香菜、控糖期、外卖预算30元以内..."
              value={profile.preferences ?? ''}
              onChange={(e) => onChange({ ...profile, preferences: e.target.value })}
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-white px-3 py-2 text-sm"
            />
          </div>

          {targets && (
            <div className="flex items-center gap-2 rounded-xl bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-secondary)]">
              <Flame className="h-4 w-4 shrink-0 text-[var(--color-carbs)]" />
              <span>
                BMR {targets.bmr} kcal · TDEE {targets.tdee} kcal · {targets.formulaNote}
              </span>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
