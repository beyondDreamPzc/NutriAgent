import { useEffect, useState } from 'react';
import { KeyRound, Lock, X } from 'lucide-react';
import type { HealthStatus, LlmClientOverride } from '../types';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  health: HealthStatus | null;
  override: LlmClientOverride;
  onSave: (next: LlmClientOverride) => void;
}

const PRESETS = [
  {
    label: 'DeepSeek (推荐性价比)',
    provider: 'openai_compatible' as const,
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
  },
  {
    label: '通义千问 DashScope',
    provider: 'openai_compatible' as const,
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    model: 'qwen-plus',
  },
  {
    label: 'Google Gemini (支持拍照识餐)',
    provider: 'gemini' as const,
    baseUrl: '',
    model: 'gemini-2.0-flash',
  },
  {
    label: 'SiliconFlow 硅基流动',
    provider: 'openai_compatible' as const,
    baseUrl: 'https://api.siliconflow.cn/v1',
    model: 'Qwen/Qwen2.5-72B-Instruct',
  },
  {
    label: 'OpenAI (支持拍照识餐)',
    provider: 'openai_compatible' as const,
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
  },
];

export function SettingsModal({ open, onClose, health, override, onSave }: SettingsModalProps) {
  const [draft, setDraft] = useState<LlmClientOverride>(override);

  // Sync draft with persisted override whenever modal opens
  useEffect(() => {
    if (open) {
      setDraft(override);
    }
  }, [open, override]);

  // Close on Escape key
  useEffect(() => {
    if (!open) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        onClose();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const overrideDisabled = health?.allowClientKeyOverride === false;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[1px]"
    >
      <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl border border-[var(--border-subtle)] bg-white p-5 shadow-xl">
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
          <div className="flex items-center gap-2">
            <KeyRound className="h-5 w-5 text-[var(--color-primary)]" />
            <h2 id="settings-title" className="text-base font-semibold">
              大模型接口配置
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭弹窗"
            className="rounded-lg p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 space-y-4 text-sm">
          <div className="rounded-xl bg-[var(--bg-subtle)] p-3 text-xs text-[var(--text-secondary)]">
            <div>
              服务端默认模式：
              <strong className="ml-1 text-[var(--text-primary)]">
                {health?.llmMode === 'live_llm'
                  ? `已配置在线模型 (${health.provider} / ${health.model})`
                  : '演示引擎模式（可在 .env 配置全局 Key 供所有访客免配置使用）'}
              </strong>
            </div>
            <div className="mt-1">
              {overrideDisabled
                ? '当前站点管理员已关闭浏览器端自定义 API Key 覆盖，所有请求统一由服务端托管模型执行。'
                : '若你在这里填入临时 API Key，仅保存在当前浏览器本地，用于调试或覆盖服务端默认配置（自定义 Base URL 仅允许 https:// 公网地址）。'}
            </div>
          </div>

          {overrideDisabled ? (
            <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <Lock className="h-4 w-4 shrink-0 text-amber-700" />
              <span>已启用服务端统一托管模式（ALLOW_CLIENT_KEY_OVERRIDE=false）。</span>
            </div>
          ) : (
            <>
              <div>
                <span className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                  快速填充常用厂商模板
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {PRESETS.map((p) => (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() =>
                        setDraft({
                          ...draft,
                          provider: p.provider,
                          baseUrl: p.baseUrl,
                          model: p.model,
                        })
                      }
                      className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1 text-xs hover:bg-[var(--bg-subtle)]"
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="llm-provider" className="block text-xs text-[var(--text-secondary)] mb-1">
                    接口协议
                  </label>
                  <select
                    id="llm-provider"
                    value={draft.provider || 'openai_compatible'}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        provider: e.target.value as LlmClientOverride['provider'],
                      })
                    }
                    className="w-full rounded-xl border border-[var(--border-subtle)] px-3 py-2 text-sm"
                  >
                    <option value="openai_compatible">OpenAI 兼容接口</option>
                    <option value="gemini">Google Gemini 原生</option>
                    <option value="demo">强制使用本地演示引擎</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="llm-model" className="block text-xs text-[var(--text-secondary)] mb-1">
                    模型名称 (Model)
                  </label>
                  <input
                    id="llm-model"
                    type="text"
                    placeholder="deepseek-chat / gemini-2.0-flash"
                    value={draft.model || ''}
                    onChange={(e) => setDraft({ ...draft, model: e.target.value })}
                    className="w-full rounded-xl border border-[var(--border-subtle)] px-3 py-2 text-sm"
                  />
                </div>
              </div>

              {draft.provider !== 'gemini' && draft.provider !== 'demo' && (
                <div>
                  <label htmlFor="llm-baseurl" className="block text-xs text-[var(--text-secondary)] mb-1">
                    Base URL
                  </label>
                  <input
                    id="llm-baseurl"
                    type="url"
                    placeholder="https://api.deepseek.com/v1"
                    value={draft.baseUrl || ''}
                    onChange={(e) => setDraft({ ...draft, baseUrl: e.target.value })}
                    className="w-full rounded-xl border border-[var(--border-subtle)] px-3 py-2 text-sm"
                  />
                </div>
              )}

              {draft.provider !== 'demo' && (
                <div>
                  <label htmlFor="llm-apikey" className="block text-xs text-[var(--text-secondary)] mb-1">
                    API Key（留空则使用服务端 .env 配置）
                  </label>
                  <input
                    id="llm-apikey"
                    type="password"
                    autoComplete="off"
                    placeholder="sk-..."
                    value={draft.apiKey || ''}
                    onChange={(e) => setDraft({ ...draft, apiKey: e.target.value })}
                    className="w-full rounded-xl border border-[var(--border-subtle)] px-3 py-2 text-sm"
                  />
                </div>
              )}
            </>
          )}
        </div>

        <div className="mt-5 flex items-center justify-between border-t border-[var(--border-subtle)] pt-3">
          {!overrideDisabled ? (
            <button
              type="button"
              onClick={() => {
                const cleared: LlmClientOverride = {};
                setDraft(cleared);
                onSave(cleared);
                onClose();
              }}
              className="text-xs text-[var(--text-secondary)] underline hover:text-[var(--text-primary)]"
            >
              恢复服务端默认
            </button>
          ) : (
            <span />
          )}

          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-[var(--border-subtle)] px-4 py-2 text-xs font-medium hover:bg-[var(--bg-subtle)]"
            >
              {overrideDisabled ? '关闭' : '取消'}
            </button>
            {!overrideDisabled && (
              <button
                type="button"
                onClick={() => {
                  onSave({
                    ...draft,
                    baseUrl: draft.baseUrl?.trim(),
                    model: draft.model?.trim(),
                    apiKey: draft.apiKey?.trim(),
                  });
                  onClose();
                }}
                className="rounded-xl bg-[var(--color-primary)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--color-primary-hover)]"
              >
                保存设置
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
