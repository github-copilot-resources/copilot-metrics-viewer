// @vitest-environment node
import { describe, it, expect, vi, afterEach } from 'vitest';
import { AiUpstreamError, buildChatCompletionsUrl, callChatCompletions } from '../server/services/ai-llm-client';

afterEach(() => vi.unstubAllGlobals());

describe('buildChatCompletionsUrl', () => {
  it.each([
    ['https://api.openai.com/v1', 'https://api.openai.com/v1/chat/completions'],
    ['https://api.openai.com/v1/', 'https://api.openai.com/v1/chat/completions'],
    ['http://localhost:11434/v1//', 'http://localhost:11434/v1/chat/completions'],
    ['  https://x.openai.azure.com/openai/v1 ', 'https://x.openai.azure.com/openai/v1/chat/completions'],
  ])('%s -> %s', (base, expected) => {
    expect(buildChatCompletionsUrl(base)).toBe(expected);
  });
});

describe('callChatCompletions', () => {
  it('posts to the configured endpoint with a Bearer key and tools', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ choices: [] }) });
    vi.stubGlobal('fetch', fetchMock);

    const tools = [{ type: 'function', function: { name: 't' } }];
    await callChatCompletions('https://llm.example/v1', 'sk-test', 'my-model', [{ role: 'user', content: 'hi' }], tools);

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://llm.example/v1/chat/completions');
    expect(init.headers.Authorization).toBe('Bearer sk-test');
    expect(JSON.parse(init.body)).toMatchObject({ model: 'my-model', tools, tool_choice: 'auto' });
  });

  it('throws AiUpstreamError with the status and without the upstream body', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: false,
      status: 401,
      text: async () => 'secret body',
    }));

    let err: unknown;
    try {
      await callChatCompletions('https://llm.example/v1', 'k', 'm', [], []);
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(AiUpstreamError);
    expect((err as AiUpstreamError).status).toBe(401);
    expect((err as AiUpstreamError).message).not.toContain('secret');
  });
});
