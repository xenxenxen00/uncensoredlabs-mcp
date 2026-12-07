import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  REASONING_EFFORTS,
  chatCompletion,
  formatKeyStatusMarkdown,
  formatModelsMarkdown,
  getApiKeyStatus,
  listModels,
  type ChatMessage,
  type ClientConfig,
} from './api.js';

export const SERVER_NAME = 'uncensoredlabs-mcp';
export const SERVER_VERSION = '0.1.0';

export interface CreateServerOptions extends ClientConfig {
  name?: string;
  version?: string;
}

export function createUncensoredLabsServer(
  options: CreateServerOptions = {},
): McpServer {
  const server = new McpServer({
    name: options.name ?? SERVER_NAME,
    version: options.version ?? SERVER_VERSION,
  });

  const clientConfig: ClientConfig = {
    baseUrl: options.baseUrl,
    apiKey: options.apiKey,
    fetch: options.fetch,
  };

  server.registerTool(
    'uncensoredlabs_list_models',
    {
      title: 'List UncensoredLabs Models',
      description:
        'List live enabled models on UncensoredLabs (GET /v1/models) with context length, max output tokens, capabilities, reasoning efforts, and per-1M token USD pricing. No API key required.',
      inputSchema: {
        classification: z
          .enum(['all', 'abliterated', 'standard', 'uncensored'])
          .optional()
          .describe('Optional filter by model classification (default: all).'),
        format: z
          .enum(['markdown', 'json'])
          .optional()
          .describe('Output format: formatted markdown table (default) or raw JSON.'),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ classification, format }) => {
      try {
        let models = await listModels(clientConfig);
        if (classification && classification !== 'all') {
          models = models.filter((m) => m.classification === classification);
        }

        const text =
          format === 'json'
            ? JSON.stringify(models, null, 2)
            : formatModelsMarkdown(models);

        return {
          content: [{ type: 'text', text }],
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return {
          isError: true,
          content: [{ type: 'text', text: `Error listing models: ${message}` }],
        };
      }
    },
  );

  server.registerTool(
    'uncensoredlabs_chat',
    {
      title: 'Chat with UncensoredLabs Model',
      description:
        'Send a chat completion request to UncensoredLabs (POST /v1/chat/completions) using UNCENSOREDLABS_API_KEY. Supports abliterated and standard frontier models, system prompts, multi-turn messages, and reasoning effort controls.',
      inputSchema: {
        model: z
          .string()
          .min(1)
          .max(200)
          .describe(
            'UncensoredLabs model ID (e.g., "deepseek-v4.1-flash-1017-abliterated", "kimi-k3.1-pro-abliterated", "glm-5.3-abliterated"). Use uncensoredlabs_list_models to see live IDs.',
          ),
        prompt: z
          .string()
          .min(1)
          .optional()
          .describe(
            'Single user prompt shorthand. Provide either prompt, messages, or both.',
          ),
        messages: z
          .array(
            z.object({
              role: z.enum(['system', 'developer', 'user', 'assistant']),
              content: z.string(),
            }),
          )
          .min(1)
          .optional()
          .describe('Full OpenAI-compatible conversation message array.'),
        system: z
          .string()
          .optional()
          .describe('Optional system prompt prepended to the conversation.'),
        reasoning_effort: z
          .enum(REASONING_EFFORTS)
          .optional()
          .describe(
            'Optional reasoning effort level (none, minimal, low, medium, high, xhigh, max, ultra).',
          ),
        temperature: z
          .number()
          .min(0)
          .max(2)
          .optional()
          .describe('Sampling temperature between 0 and 2.'),
        max_tokens: z
          .number()
          .int()
          .min(1)
          .max(512000)
          .optional()
          .describe('Maximum output tokens to generate (1 to 512000).'),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async ({
      model,
      prompt,
      messages,
      system,
      reasoning_effort,
      temperature,
      max_tokens,
    }) => {
      try {
        const finalMessages: ChatMessage[] = [];
        if (system) {
          finalMessages.push({ role: 'system', content: system });
        }
        if (messages && messages.length > 0) {
          finalMessages.push(...messages);
        }
        if (prompt) {
          finalMessages.push({ role: 'user', content: prompt });
        }

        if (finalMessages.length === 0) {
          return {
            isError: true,
            content: [
              {
                type: 'text',
                text: 'Validation error: provide at least one of `prompt` or `messages`.',
              },
            ],
          };
        }

        const result = await chatCompletion(
          {
            model,
            messages: finalMessages,
            reasoning_effort,
            temperature,
            max_tokens,
          },
          clientConfig,
        );

        const choice = result.choices?.[0];
        const assistantText = choice?.message?.content ?? '';
        const reasoningText =
          choice?.message?.reasoning_content ?? choice?.message?.reasoning ?? null;

        const parts: string[] = [];
        if (reasoningText) {
          parts.push(`<reasoning>\n${reasoningText}\n</reasoning>\n`);
        }
        parts.push(assistantText);

        if (result.usage) {
          const { prompt_tokens, completion_tokens, total_tokens } = result.usage;
          parts.push(
            `\n---\n*Model: ${result.model ?? model} | Tokens: ${prompt_tokens ?? '?'} prompt + ${completion_tokens ?? '?'} completion = ${total_tokens ?? '?'} total*`,
          );
        }

        return {
          content: [{ type: 'text', text: parts.join('\n').trim() }],
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return {
          isError: true,
          content: [{ type: 'text', text: `Error running chat completion: ${message}` }],
        };
      }
    },
  );

  server.registerTool(
    'uncensoredlabs_check_credits',
    {
      title: 'Check UncensoredLabs Credits & Key Limits',
      description:
        'Check prepaid wallet balance, active holds, available credits, and API key spend limits via GET /v1/key using UNCENSOREDLABS_API_KEY. Free read-only inspection.',
      inputSchema: {
        format: z
          .enum(['markdown', 'json'])
          .optional()
          .describe('Output format: formatted markdown summary (default) or raw JSON.'),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ format }) => {
      try {
        const status = await getApiKeyStatus(clientConfig);
        const text =
          format === 'json'
            ? JSON.stringify(status, null, 2)
            : formatKeyStatusMarkdown(status);

        return {
          content: [{ type: 'text', text }],
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return {
          isError: true,
          content: [{ type: 'text', text: `Error checking credits: ${message}` }],
        };
      }
    },
  );

  return server;
}
