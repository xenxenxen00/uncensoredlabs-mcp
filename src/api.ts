export const DEFAULT_BASE_URL = 'https://uncensoredlabs.dev/v1';
const NANO_PER_USD = 1_000_000_000;

export const REASONING_EFFORTS = [
  'none',
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
  'ultra',
] as const;

export type ReasoningEffort = (typeof REASONING_EFFORTS)[number];

export interface ModelPricing {
  input_nano_per_million: string;
  cached_nano_per_million: string;
  output_nano_per_million: string;
}

export interface UncensoredLabsModel {
  id: string;
  object: 'model';
  owned_by: string;
  name?: string;
  classification?: string;
  description?: string;
  context_length: number;
  max_output_tokens: number;
  pricing?: ModelPricing;
  capabilities?: string[];
  reasoning_efforts?: string[];
  status?: string;
}

export interface ChatMessage {
  role: 'system' | 'developer' | 'user' | 'assistant';
  content: string;
}

export interface ChatCompletionParams {
  model: string;
  messages: ChatMessage[];
  reasoning_effort?: ReasoningEffort;
  temperature?: number;
  max_tokens?: number;
}

export interface ChatCompletionResponse {
  id?: string;
  model?: string;
  choices?: Array<{
    index: number;
    message?: {
      role?: string;
      content?: string | null;
      reasoning_content?: string | null;
      reasoning?: string | null;
    };
    finish_reason?: string | null;
  }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  };
}

export interface ApiKeyStatus {
  id: string;
  name: string;
  prefix: string;
  created_at: number;
  last_used_at: number | null;
  balance_nano: string;
  reserved_nano: string;
  available_nano: string;
  balance_usd: number;
  reserved_usd: number;
  available_usd: number;
  spend_limit_nano: string | null;
  spent_nano: string;
  key_held_nano: string;
  remaining_spend_limit_nano: string | null;
  spend_limit_usd: number | null;
  spent_usd: number;
  key_held_usd: number;
  remaining_spend_limit_usd: number | null;
  request_limit: number | null;
  concurrency_limit: number | null;
  model_allowlist: string[] | null;
  plan_id: string | null;
  discount_bps: number;
}

export interface ClientConfig {
  baseUrl?: string;
  apiKey?: string | (() => string | undefined);
  fetch?: typeof globalThis.fetch;
}

export class UncensoredLabsApiError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly type?: string;

  constructor(message: string, status: number, code?: string, type?: string) {
    super(message);
    this.name = 'UncensoredLabsApiError';
    this.status = status;
    this.code = code;
    this.type = type;
  }
}

export function normalizeBaseUrl(baseUrl?: string): string {
  const raw = baseUrl || process.env.UNCENSOREDLABS_BASE_URL || DEFAULT_BASE_URL;
  return raw.replace(/\/+$/, '');
}

export function resolveApiKey(apiKey?: string | (() => string | undefined)): string | undefined {
  if (typeof apiKey === 'function') {
    return apiKey();
  }
  return apiKey ?? process.env.UNCENSOREDLABS_API_KEY;
}

export function formatNanoUsdPerMillion(nano?: string | number | null): string {
  if (nano === undefined || nano === null) {
    return 'n/a';
  }
  const num = Number(nano);
  if (!Number.isFinite(num)) {
    return 'n/a';
  }
  const usd = num / NANO_PER_USD;
  let formatted = usd.toFixed(6).replace(/0+$/, '').replace(/\.$/, '');
  if (!formatted.includes('.')) {
    formatted += '.00';
  } else if (formatted.split('.')[1].length === 1) {
    formatted += '0';
  }
  return `$${formatted}/1M`;
}

export function formatUsd(value: number | null | undefined): string {
  if (value === null || value === undefined) {
    return 'unlimited';
  }
  if (value !== 0 && Math.abs(value) < 0.01) {
    return `$${value.toFixed(6).replace(/0+$/, '').replace(/\.$/, '')}`;
  }
  return `$${value.toFixed(4)}`;
}

async function parseError(response: Response): Promise<UncensoredLabsApiError> {
  let message = response.statusText || 'Request failed';
  let code: string | undefined;
  let type: string | undefined;
  try {
    const body = (await response.json()) as {
      error?: { message?: string; code?: string; type?: string };
    };
    if (body?.error?.message) {
      message = body.error.message;
      code = body.error.code;
      type = body.error.type;
    }
  } catch {
    // Response body is not JSON
  }
  return new UncensoredLabsApiError(
    `UncensoredLabs API error (${response.status}): ${message}`,
    response.status,
    code,
    type,
  );
}

export async function listModels(
  config: ClientConfig = {},
  options: { useApiKey?: boolean } = {},
): Promise<UncensoredLabsModel[]> {
  const fetchImpl = config.fetch ?? globalThis.fetch;
  const baseUrl = normalizeBaseUrl(config.baseUrl);
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };

  if (options.useApiKey) {
    const apiKey = resolveApiKey(config.apiKey);
    if (apiKey) {
      headers.Authorization = `Bearer ${apiKey}`;
    }
  }

  const response = await fetchImpl(`${baseUrl}/models`, {
    method: 'GET',
    headers,
  });

  if (!response.ok) {
    throw await parseError(response);
  }

  const body = (await response.json()) as { data?: UncensoredLabsModel[] };
  if (!body || !Array.isArray(body.data)) {
    throw new Error('Unexpected response format from /v1/models');
  }
  return body.data;
}

export async function chatCompletion(
  params: ChatCompletionParams,
  config: ClientConfig = {},
): Promise<ChatCompletionResponse> {
  const apiKey = resolveApiKey(config.apiKey);
  if (!apiKey) {
    throw new Error(
      'UNCENSOREDLABS_API_KEY is required for uncensoredlabs_chat. Set the UNCENSOREDLABS_API_KEY environment variable.',
    );
  }

  const fetchImpl = config.fetch ?? globalThis.fetch;
  const baseUrl = normalizeBaseUrl(config.baseUrl);

  const payload: Record<string, unknown> = {
    model: params.model,
    messages: params.messages,
    stream: false,
  };
  if (params.reasoning_effort !== undefined) {
    payload.reasoning_effort = params.reasoning_effort;
  }
  if (params.temperature !== undefined) {
    payload.temperature = params.temperature;
  }
  if (params.max_tokens !== undefined) {
    payload.max_tokens = params.max_tokens;
  }

  const response = await fetchImpl(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    throw await parseError(response);
  }

  return (await response.json()) as ChatCompletionResponse;
}

export async function getApiKeyStatus(
  config: ClientConfig = {},
): Promise<ApiKeyStatus> {
  const apiKey = resolveApiKey(config.apiKey);
  if (!apiKey) {
    throw new Error(
      'UNCENSOREDLABS_API_KEY is required for uncensoredlabs_check_credits. Set the UNCENSOREDLABS_API_KEY environment variable.',
    );
  }

  const fetchImpl = config.fetch ?? globalThis.fetch;
  const baseUrl = normalizeBaseUrl(config.baseUrl);

  const response = await fetchImpl(`${baseUrl}/key`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      Accept: 'application/json',
    },
  });

  if (!response.ok) {
    throw await parseError(response);
  }

  const body = (await response.json()) as { data?: ApiKeyStatus };
  if (!body || !body.data) {
    throw new Error('Unexpected response format from /v1/key');
  }
  return body.data;
}

export function formatModelsMarkdown(models: UncensoredLabsModel[]): string {
  if (models.length === 0) {
    return 'No models available.';
  }

  const header = [
    `# UncensoredLabs Models (${models.length})`,
    '',
    '| Model ID | Type | Context | Max Output | Capabilities | Reasoning Efforts | Pricing (In / Cached / Out per 1M) |',
    '| --- | --- | ---: | ---: | --- | --- | --- |',
  ];

  const rows = models.map((m) => {
    const caps = (m.capabilities ?? []).join(', ') || 'text';
    const efforts = (m.reasoning_efforts ?? []).join(', ') || 'default';
    const pricing = m.pricing
      ? `${formatNanoUsdPerMillion(m.pricing.input_nano_per_million)} / ${formatNanoUsdPerMillion(m.pricing.cached_nano_per_million)} / ${formatNanoUsdPerMillion(m.pricing.output_nano_per_million)}`
      : 'n/a';
    const ctx = typeof m.context_length === 'number' ? m.context_length.toLocaleString('en-US') : 'n/a';
    const maxOut =
      typeof m.max_output_tokens === 'number'
        ? m.max_output_tokens.toLocaleString('en-US')
        : 'n/a';
    return `| \`${m.id}\` | ${m.classification ?? 'standard'} | ${ctx} | ${maxOut} | ${caps} | ${efforts} | ${pricing} |`;
  });

  return [...header, ...rows].join('\n');
}

export function formatKeyStatusMarkdown(status: ApiKeyStatus): string {
  const lines = [
    '# UncensoredLabs Credits & API Key Status',
    '',
    '## Wallet Balance',
    `- **Available**: ${formatUsd(status.available_usd)} (\`${status.available_nano}\` nano-USD)`,
    `- **Total Balance**: ${formatUsd(status.balance_usd)} (\`${status.balance_nano}\` nano-USD)`,
    `- **Reserved (Active Holds)**: ${formatUsd(status.reserved_usd)} (\`${status.reserved_nano}\` nano-USD)`,
    `- **Plan**: ${status.plan_id ?? 'pay-as-you-go'}`,
    `- **Discount**: ${(status.discount_bps / 100).toFixed(2)}% (${status.discount_bps} bps)`,
    '',
    '## API Key Limits',
    `- **Name**: ${status.name} (\`${status.prefix}\`)`,
    `- **Spent**: ${formatUsd(status.spent_usd)}`,
    `- **Key Held**: ${formatUsd(status.key_held_usd)}`,
    `- **Spend Limit**: ${formatUsd(status.spend_limit_usd)}`,
    `- **Remaining Spend Limit**: ${formatUsd(status.remaining_spend_limit_usd)}`,
    `- **Concurrency Limit**: ${status.concurrency_limit ?? 'default'}`,
    `- **Request Limit**: ${status.request_limit ?? 'unlimited'}`,
    `- **Model Allowlist**: ${status.model_allowlist ? status.model_allowlist.join(', ') : 'all enabled models'}`,
  ];
  return lines.join('\n');
}
