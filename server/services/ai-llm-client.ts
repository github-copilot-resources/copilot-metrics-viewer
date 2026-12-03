/**
 * Minimal client for OpenAI-compatible chat completions endpoints
 * (OpenAI, Azure OpenAI /openai/v1, Ollama, LiteLLM, OpenRouter, ...).
 *
 * The base URL and API key must come from server config, never from request input.
 */

export class AiUpstreamError extends Error {
  constructor(public status: number) {
    super(`AI endpoint returned HTTP ${status}`);
    this.name = 'AiUpstreamError';
  }
}

export function buildChatCompletionsUrl(baseUrl: string): string {
  return `${baseUrl.trim().replace(/\/+$/, '')}/chat/completions`;
}

export async function callChatCompletions<TResponse>(
  baseUrl: string,
  apiKey: string,
  model: string,
  messages: unknown[],
  tools: unknown[],
): Promise<TResponse> {
  const response = await fetch(buildChatCompletionsUrl(baseUrl), {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model,
      messages,
      tools,
      tool_choice: 'auto',
      temperature: 0.3,
      max_tokens: 2000,
    }),
  });

  // The upstream body is intentionally not surfaced: it can echo request details.
  if (!response.ok) {
    throw new AiUpstreamError(response.status);
  }

  return response.json() as Promise<TResponse>;
}
