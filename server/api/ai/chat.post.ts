/**
 * AI Chat Endpoint — POST /api/ai/chat
 *
 * Orchestrates the tool-calling loop between the client, an OpenAI-compatible
 * chat completions endpoint (NUXT_AI_BASE_URL + NUXT_AI_API_KEY), and the
 * local tool executor. Returns a streaming or non-streaming LLM response.
 *
 * Flow:
 *   1. Client sends { question, conversationHistory?, currentTab?, queryParams?, dashboardData? }
 *   2. We build messages + tool definitions and call the chat completions API
 *   3. If the LLM responds with tool_calls, we execute them and loop
 *   4. When the LLM returns a text response, we stream it back
 */

import { aiTools, buildSystemPrompt } from '../../services/ai-tools';
import { executeTool, type ToolCallRequest } from '../../services/ai-tool-executor';
import { isMockMode } from '../../services/github-copilot-usage-api-mock';
import { generateMockChatResponse } from '../../services/ai-chat-mock';
import { AiUpstreamError, callChatCompletions } from '../../services/ai-llm-client';
import { createLogger } from '../../utils/logger'

const logger = createLogger('ai-chat')

interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_calls?: ToolCall[];
  tool_call_id?: string;
}

interface ToolCall {
  id: string;
  type: 'function';
  function: {
    name: string;
    arguments: string;
  };
}

interface ChatCompletionResponse {
  choices: Array<{
    message: {
      role: string;
      content: string | null;
      tool_calls?: ToolCall[];
    };
    finish_reason: string;
  }>;
  usage?: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
  };
}

interface ChatRequest {
  question: string;
  conversationHistory?: ChatMessage[];
  currentTab?: string;
  queryParams?: Record<string, string>;
  dashboardData?: {
    metrics?: unknown[];
    seats?: unknown[];
    totalSeats?: number;
    userMetrics?: unknown[];
    reportData?: unknown[];
  };
}

const DEFAULT_AI_BASE_URL = 'https://api.openai.com/v1';
const MAX_TOOL_ROUNDS = 5;

export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig(event);

  // Feature gate check
  if (!config.public.enableAiChat) {
    throw createError({
      statusCode: 403,
      statusMessage: 'AI Chat is not enabled. Set NUXT_PUBLIC_ENABLE_AI_CHAT=true to enable.',
    });
  }

  const body = await readBody<ChatRequest>(event);
  if (!body?.question?.trim()) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Question is required.',
    });
  }

  // Mock mode: return canned responses without calling the AI endpoint
  if (isMockMode()) {
    const mockCachedData = {
      metrics: body.dashboardData?.metrics as any,
      originalMetrics: undefined,
      reportData: body.dashboardData?.reportData as any,
      seats: body.dashboardData?.seats as any,
      totalSeats: body.dashboardData?.totalSeats,
      userMetrics: body.dashboardData?.userMetrics as any,
    };
    return generateMockChatResponse(body.question, body.currentTab, mockCachedData);
  }

  // The endpoint and key come from server config only, never from the request.
  const aiApiKey = String((config as Record<string, unknown>).aiApiKey || '').trim();
  const aiBaseUrl = String((config as Record<string, unknown>).aiBaseUrl || DEFAULT_AI_BASE_URL);
  if (!aiApiKey) {
    throw createError({
      statusCode: 401,
      statusMessage: 'missing_token',
      data: {
        code: 'missing_token',
        message: 'No AI API key configured. An administrator can set NUXT_AI_API_KEY (and optionally NUXT_AI_BASE_URL and NUXT_AI_MODEL) in the server environment.',
      },
    });
  }

  const model = (config as Record<string, unknown>).aiModel as string || 'gpt-4o';
  const maxRounds = parseInt(String((config as Record<string, unknown>).aiMaxToolRounds || MAX_TOOL_ROUNDS), 10);

  // Build the system prompt with page context
  const systemPrompt = buildSystemPrompt({
    currentTab: body.currentTab,
    scope: body.queryParams?.scope,
    identifier: body.queryParams?.githubOrg || body.queryParams?.githubEnt,
    dateRange: {
      since: body.queryParams?.since,
      until: body.queryParams?.until,
    },
  });

  // Build message history
  const messages: ChatMessage[] = [
    { role: 'system', content: systemPrompt },
  ];

  // Add conversation history if provided (skip system messages — we provide our own)
  if (body.conversationHistory?.length) {
    for (const msg of body.conversationHistory) {
      if (msg.role !== 'system') {
        messages.push(msg);
      }
    }
  }

  // Add the current question
  messages.push({ role: 'user', content: body.question });

  // Prepare cached data from the dashboard for tool execution
  const cachedData = {
    metrics: body.dashboardData?.metrics as any,
    originalMetrics: undefined,
    reportData: body.dashboardData?.reportData as any,
    seats: body.dashboardData?.seats as any,
    totalSeats: body.dashboardData?.totalSeats,
    userMetrics: body.dashboardData?.userMetrics as any,
  };

  // Tool-calling loop
  let round = 0;
  let lastResponse: ChatCompletionResponse | null = null;
  const toolsUsed: string[] = [];

  while (round < maxRounds) {
    round++;

    try {
      lastResponse = await callChatCompletions<ChatCompletionResponse>(aiBaseUrl, aiApiKey, model, messages, aiTools);
    } catch (error: unknown) {
      const status = error instanceof AiUpstreamError ? error.status : 0;
      logger.error(`AI endpoint error (round ${round}, status ${status || 'n/a'}):`, { requestId: event.context.requestId });

      if (status === 401 || status === 403) {
        throw createError({
          statusCode: 401,
          statusMessage: 'invalid_token',
          data: {
            code: 'invalid_token',
            message: 'The AI endpoint rejected the API key. Check NUXT_AI_API_KEY and NUXT_AI_BASE_URL.',
          },
        });
      }
      if (status === 404) {
        throw createError({
          statusCode: 502,
          statusMessage: 'The AI endpoint returned 404. Check NUXT_AI_BASE_URL and that NUXT_AI_MODEL exists on it.',
        });
      }
      if (status === 429) {
        throw createError({
          statusCode: 429,
          statusMessage: 'AI endpoint rate limit exceeded. Please try again later.',
        });
      }

      throw createError({
        statusCode: 502,
        statusMessage: status ? `AI endpoint error (HTTP ${status}).` : 'Could not reach the AI endpoint.',
      });
    }

    const choice = lastResponse.choices?.[0];
    if (!choice) {
      throw createError({ statusCode: 502, statusMessage: 'No response from the AI endpoint.' });
    }

    // If the LLM wants to call tools, execute them
    if (choice.finish_reason === 'tool_calls' || choice.message.tool_calls?.length) {
      // Add the assistant's tool-call message to the conversation
      messages.push({
        role: 'assistant',
        content: choice.message.content,
        tool_calls: choice.message.tool_calls,
      });

      // Execute each tool call
      for (const tc of choice.message.tool_calls || []) {
        let args: Record<string, string> = {};
        try {
          args = JSON.parse(tc.function.arguments || '{}');
        } catch {
          // If arguments aren't valid JSON, pass empty
        }

        const toolRequest: ToolCallRequest = {
          name: tc.function.name,
          arguments: args,
        };

        toolsUsed.push(tc.function.name);
        const result = await executeTool(toolRequest, cachedData, event);

        // Add tool result to conversation
        messages.push({
          role: 'tool',
          content: result.data,
          tool_call_id: tc.id,
        });
      }

      // Continue the loop — the LLM will process tool results
      continue;
    }

    // LLM returned a text response — we're done
    return {
      answer: choice.message.content || 'I wasn\'t able to generate a response. Please try rephrasing your question.',
      toolsUsed,
      rounds: round,
      usage: lastResponse.usage,
    };
  }

  // If we exhausted all rounds, return the last response
  const lastContent = lastResponse?.choices?.[0]?.message?.content;
  return {
    answer: lastContent || 'I reached the maximum number of analysis steps. Please try a more specific question.',
    toolsUsed,
    rounds: round,
    usage: lastResponse?.usage,
  };
});
