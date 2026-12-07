import type { LlmClientOverride } from './types.js';

export interface ResolvedLlmConfig {
  provider: 'openai_compatible' | 'gemini' | 'demo';
  baseUrl: string;
  apiKey: string;
  model: string;
  visionSupported: boolean;
}

export function resolveLlmConfig(override?: LlmClientOverride): ResolvedLlmConfig {
  const allowOverride = process.env.ALLOW_CLIENT_KEY_OVERRIDE !== 'false';
  const useOverride = allowOverride && override && override.apiKey?.trim();

  const provider =
    (useOverride && override?.provider) ||
    (process.env.LLM_PROVIDER as ResolvedLlmConfig['provider']) ||
    'openai_compatible';

  const apiKey = (useOverride ? override?.apiKey?.trim() : process.env.LLM_API_KEY?.trim()) || '';
  const baseUrl =
    (useOverride && override?.baseUrl?.trim()) ||
    process.env.LLM_BASE_URL?.trim() ||
    'https://api.deepseek.com/v1';
  const model =
    (useOverride && override?.model?.trim()) ||
    process.env.LLM_MODEL?.trim() ||
    (provider === 'gemini' ? 'gemini-2.0-flash' : 'deepseek-chat');

  const visionSupported =
    provider === 'gemini' ||
    process.env.LLM_VISION_SUPPORTED === 'true' ||
    /gpt-4o|gpt-4\.1|gemini|vl|vision|claude-3|claude-sonnet/i.test(model);

  if (!apiKey || provider === 'demo' || override?.provider === 'demo') {
    return {
      provider: 'demo',
      baseUrl: '',
      apiKey: '',
      model: 'nutri-deterministic-demo',
      visionSupported: false,
    };
  }

  return {
    provider,
    baseUrl: baseUrl.replace(/\/+$/, ''),
    apiKey,
    model,
    visionSupported,
  };
}

export function extractJsonObject<T>(rawText: string): T {
  const trimmed = rawText.trim();
  const fencedMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  const candidate = fencedMatch ? fencedMatch[1].trim() : trimmed;

  try {
    return JSON.parse(candidate) as T;
  } catch {
    const firstBrace = candidate.indexOf('{');
    const lastBrace = candidate.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      return JSON.parse(candidate.slice(firstBrace, lastBrace + 1)) as T;
    }
    throw new Error('Failed to parse structured JSON from LLM response');
  }
}

export async function callLlmJson<T>(params: {
  config: ResolvedLlmConfig;
  systemPrompt: string;
  userPrompt: string;
  imageDataUrl?: string;
}): Promise<T> {
  const { config, systemPrompt, userPrompt, imageDataUrl } = params;

  if (config.provider === 'gemini') {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      config.model
    )}:generateContent?key=${encodeURIComponent(config.apiKey)}`;

    const parts: Array<Record<string, unknown>> = [{ text: `${systemPrompt}\n\n${userPrompt}` }];

    if (imageDataUrl) {
      const match = imageDataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
      if (match) {
        parts.push({
          inline_data: {
            mime_type: match[1],
            data: match[2],
          },
        });
      }
    }

    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts }],
        generationConfig: {
          temperature: 0.3,
          responseMimeType: 'application/json',
        },
      }),
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Gemini API error (${res.status}): ${errText.slice(0, 240)}`);
    }

    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) {
      throw new Error('Gemini returned empty response');
    }
    return extractJsonObject<T>(text);
  }

  // OpenAI-compatible chat completions (DeepSeek, Qwen, SiliconFlow, OpenAI, Moonshot)
  const endpoint = `${config.baseUrl}/chat/completions`;
  const userContent: unknown =
    imageDataUrl && config.visionSupported
      ? [
          { type: 'text', text: userPrompt },
          { type: 'image_url', image_url: { url: imageDataUrl } },
        ]
      : userPrompt;

  const payload = {
    model: config.model,
    temperature: 0.3,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userContent },
    ],
    response_format: { type: 'json_object' },
  };

  let res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.apiKey}`,
    },
    body: JSON.stringify(payload),
  });

  // Fallback if provider doesn't support response_format
  if (!res.ok && res.status === 400) {
    const fallbackPayload = {
      model: config.model,
      temperature: 0.3,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userContent },
      ],
    };
    res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify(fallbackPayload),
    });
  }

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`LLM API error (${res.status}): ${errText.slice(0, 240)}`);
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const content = data.choices?.[0]?.message?.content;
  if (!content) {
    throw new Error('LLM returned empty content');
  }
  return extractJsonObject<T>(content);
}
