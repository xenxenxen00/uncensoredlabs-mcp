import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterEach, describe, expect, it } from 'vitest';
import { createUncensoredLabsServer } from '../src/server.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

const SAMPLE_MODELS = {
  object: 'list',
  data: [
    {
      id: 'deepseek-v4.1-flash-1017-abliterated',
      object: 'model',
      owned_by: 'DeepSeek',
      name: 'DeepSeek V4.1 Flash 1017 Abliterated',
      classification: 'abliterated',
      context_length: 1048576,
      max_output_tokens: 131072,
      pricing: {
        input_nano_per_million: '120000000',
        cached_nano_per_million: '19000000',
        output_nano_per_million: '450000000',
      },
      capabilities: ['text', 'streaming', 'tools', 'images'],
      reasoning_efforts: ['none', 'low', 'high', 'max'],
      status: 'available',
    },
    {
      id: 'minimax-m3.1-flash',
      object: 'model',
      owned_by: 'MiniMax',
      name: 'MiniMax M3.1 Flash',
      classification: 'standard',
      context_length: 1048576,
      max_output_tokens: 512000,
      pricing: {
        input_nano_per_million: '20000000',
        cached_nano_per_million: '2000000',
        output_nano_per_million: '80000000',
      },
      capabilities: ['text', 'streaming', 'tools', 'images'],
      reasoning_efforts: ['low', 'high', 'max'],
      status: 'available',
    },
  ],
};

const SAMPLE_KEY_STATUS = {
  object: 'api_key',
  data: {
    id: 'key_abc123',
    name: 'MCP Agent Key',
    prefix: 'ul_live_9876',
    created_at: 1765000000,
    last_used_at: null,
    balance_nano: '25000000000',
    reserved_nano: '1000000000',
    available_nano: '24000000000',
    balance_usd: 25.0,
    reserved_usd: 1.0,
    available_usd: 24.0,
    spend_limit_nano: '100000000000',
    spent_nano: '3500000000',
    key_held_nano: '1000000000',
    remaining_spend_limit_nano: '95500000000',
    spend_limit_usd: 100.0,
    spent_usd: 3.5,
    key_held_usd: 1.0,
    remaining_spend_limit_usd: 95.5,
    request_limit: null,
    concurrency_limit: 20,
    model_allowlist: null,
    plan_id: 'payg',
    discount_bps: 250,
  },
};

async function createConnectedClient(options: Parameters<typeof createUncensoredLabsServer>[0]) {
  const server = createUncensoredLabsServer(options);
  const client = new Client({ name: 'test-client', version: '0.1.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([
    server.connect(serverTransport),
    client.connect(clientTransport),
  ]);
  return {
    client,
    server,
    async close() {
      await client.close();
      await server.close();
    },
  };
}

function getFirstText(result: Awaited<ReturnType<Client['callTool']>>): string {
  const content = result.content as Array<{ type: string; text?: string }>;
  const first = content[0];
  return first?.type === 'text' && typeof first.text === 'string' ? first.text : '';
}

describe('@uncensoredlabs/mcp server', () => {
  const originalKey = process.env.UNCENSOREDLABS_API_KEY;

  afterEach(() => {
    if (originalKey === undefined) {
      delete process.env.UNCENSOREDLABS_API_KEY;
    } else {
      process.env.UNCENSOREDLABS_API_KEY = originalKey;
    }
  });

  it('registers all 3 expected MCP tools', async () => {
    const conn = await createConnectedClient({});
    try {
      const { tools } = await conn.client.listTools();
      const names = tools.map((t) => t.name).sort();
      expect(names).toEqual([
        'uncensoredlabs_chat',
        'uncensoredlabs_check_credits',
        'uncensoredlabs_list_models',
      ]);
    } finally {
      await conn.close();
    }
  });

  it('lists models anonymously via uncensoredlabs_list_models', async () => {
    delete process.env.UNCENSOREDLABS_API_KEY;
    let seenUrl = '';
    let seenAuth: string | null = null;

    const mockFetch: typeof fetch = async (input, init) => {
      seenUrl = typeof input === 'string' ? input : input.toString();
      seenAuth = new Headers(init?.headers).get('authorization');
      return new Response(JSON.stringify(SAMPLE_MODELS), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    };

    const conn = await createConnectedClient({ fetch: mockFetch });
    try {
      const res = await conn.client.callTool({
        name: 'uncensoredlabs_list_models',
        arguments: {},
      });
      expect(res.isError).toBeFalsy();
      expect(seenUrl).toBe('https://uncensoredlabs.dev/v1/models');
      expect(seenAuth).toBeNull();
      const text = getFirstText(res);
      expect(text).toContain('deepseek-v4.1-flash-1017-abliterated');
      expect(text).toContain('$0.12/1M / $0.019/1M / $0.45/1M');
      expect(text).toContain('minimax-m3.1-flash');

      // Filter by classification + JSON output
      const ablitRes = await conn.client.callTool({
        name: 'uncensoredlabs_list_models',
        arguments: { classification: 'abliterated', format: 'json' },
      });
      const parsed = JSON.parse(getFirstText(ablitRes));
      expect(parsed).toHaveLength(1);
      expect(parsed[0].id).toBe('deepseek-v4.1-flash-1017-abliterated');
    } finally {
      await conn.close();
    }
  });

  it('calls /v1/chat/completions via uncensoredlabs_chat with system, prompt, and options', async () => {
    let capturedBody: Record<string, unknown> = {};
    let capturedAuth: string | null = null;

    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      expect(url).toBe('https://uncensoredlabs.dev/v1/chat/completions');
      capturedAuth = new Headers(init?.headers).get('authorization');
      capturedBody = JSON.parse(String(init?.body ?? '{}'));
      return new Response(
        JSON.stringify({
          id: 'chatcmpl-1',
          model: 'deepseek-v4.1-flash-1017-abliterated',
          choices: [
            {
              index: 0,
              message: {
                role: 'assistant',
                reasoning_content: 'Step 1: analyze.',
                content: 'Final answer: 42.',
              },
              finish_reason: 'stop',
            },
          ],
          usage: {
            prompt_tokens: 20,
            completion_tokens: 15,
            total_tokens: 35,
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    };

    const conn = await createConnectedClient({
      apiKey: 'ul_test_chat_key',
      fetch: mockFetch,
    });
    try {
      const res = await conn.client.callTool({
        name: 'uncensoredlabs_chat',
        arguments: {
          model: 'deepseek-v4.1-flash-1017-abliterated',
          system: 'Be concise.',
          prompt: 'What is the answer?',
          reasoning_effort: 'high',
          temperature: 0.3,
          max_tokens: 1024,
        },
      });
      expect(res.isError).toBeFalsy();
      expect(capturedAuth).toBe('Bearer ul_test_chat_key');
      expect(capturedBody).toEqual({
        model: 'deepseek-v4.1-flash-1017-abliterated',
        messages: [
          { role: 'system', content: 'Be concise.' },
          { role: 'user', content: 'What is the answer?' },
        ],
        stream: false,
        reasoning_effort: 'high',
        temperature: 0.3,
        max_tokens: 1024,
      });

      const text = getFirstText(res);
      expect(text).toContain('<reasoning>');
      expect(text).toContain('Step 1: analyze.');
      expect(text).toContain('Final answer: 42.');
      expect(text).toContain('35 total');
    } finally {
      await conn.close();
    }
  });

  it('returns an MCP tool error when uncensoredlabs_chat has neither prompt nor messages', async () => {
    const conn = await createConnectedClient({ apiKey: 'ul_key' });
    try {
      const res = await conn.client.callTool({
        name: 'uncensoredlabs_chat',
        arguments: { model: 'glm-5.3-abliterated' },
      });
      expect(res.isError).toBe(true);
      expect(getFirstText(res)).toContain('provide at least one of `prompt` or `messages`');
    } finally {
      await conn.close();
    }
  });

  it('returns an MCP tool error when UNCENSOREDLABS_API_KEY is missing', async () => {
    delete process.env.UNCENSOREDLABS_API_KEY;
    const conn = await createConnectedClient({});
    try {
      const chatRes = await conn.client.callTool({
        name: 'uncensoredlabs_chat',
        arguments: { model: 'glm-5.3-abliterated', prompt: 'Hi' },
      });
      expect(chatRes.isError).toBe(true);
      expect(getFirstText(chatRes)).toContain('UNCENSOREDLABS_API_KEY is required');

      const creditsRes = await conn.client.callTool({
        name: 'uncensoredlabs_check_credits',
        arguments: {},
      });
      expect(creditsRes.isError).toBe(true);
      expect(getFirstText(creditsRes)).toContain('UNCENSOREDLABS_API_KEY is required');
    } finally {
      await conn.close();
    }
  });

  it('checks prepaid credits and API key limits via uncensoredlabs_check_credits', async () => {
    let seenUrl = '';
    let seenAuth: string | null = null;

    const mockFetch: typeof fetch = async (input, init) => {
      seenUrl = typeof input === 'string' ? input : input.toString();
      seenAuth = new Headers(init?.headers).get('authorization');
      return new Response(JSON.stringify(SAMPLE_KEY_STATUS), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    };

    const conn = await createConnectedClient({
      apiKey: 'ul_credits_key',
      fetch: mockFetch,
    });
    try {
      const res = await conn.client.callTool({
        name: 'uncensoredlabs_check_credits',
        arguments: {},
      });
      expect(res.isError).toBeFalsy();
      expect(seenUrl).toBe('https://uncensoredlabs.dev/v1/key');
      expect(seenAuth).toBe('Bearer ul_credits_key');

      const text = getFirstText(res);
      expect(text).toContain('$24.0000');
      expect(text).toContain('$1.0000');
      expect(text).toContain('MCP Agent Key');
      expect(text).toContain('ul_live_9876');
      expect(text).toContain('$100.0000');

      const jsonRes = await conn.client.callTool({
        name: 'uncensoredlabs_check_credits',
        arguments: { format: 'json' },
      });
      const parsed = JSON.parse(getFirstText(jsonRes));
      expect(parsed.available_usd).toBe(24);
      expect(parsed.reserved_usd).toBe(1);
    } finally {
      await conn.close();
    }
  });

  it('handles upstream HTTP errors cleanly without crashing', async () => {
    const mockFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          error: {
            message: 'Insufficient available balance',
            type: 'billing_error',
            code: 'insufficient_credits',
          },
        }),
        { status: 402, headers: { 'content-type': 'application/json' } },
      );

    const conn = await createConnectedClient({
      apiKey: 'ul_broke_key',
      fetch: mockFetch,
    });
    try {
      const res = await conn.client.callTool({
        name: 'uncensoredlabs_chat',
        arguments: { model: 'kimi-k3.1-pro-abliterated', prompt: 'Test' },
      });
      expect(res.isError).toBe(true);
      expect(getFirstText(res)).toContain('(402): Insufficient available balance');
    } finally {
      await conn.close();
    }
  });

  it('keeps package.json mcpName and server.json registry manifest in sync', () => {
    const pkg = JSON.parse(
      readFileSync(resolve(__dirname, '..', 'package.json'), 'utf-8'),
    );
    const manifest = JSON.parse(
      readFileSync(resolve(__dirname, '..', 'server.json'), 'utf-8'),
    );

    expect(manifest.name).toBe('io.github.xenxenxen00/uncensoredlabs-mcp');
    expect(pkg.mcpName).toBe(manifest.name);
    expect(manifest.version).toBe(pkg.version);
    expect(manifest.description.length).toBeLessThanOrEqual(100);
    expect(manifest.packages[0].identifier).toBe(pkg.name);
    expect(manifest.packages[0].version).toBe(pkg.version);
  });
});
