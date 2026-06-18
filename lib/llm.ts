import type { Conversation, ConversationNode, LLMProviderConfig, UserSettings } from "@prisma/client";
import { prisma } from "@/lib/db";

export type LLMProviderType = "auto" | "openai_official" | "openai_compatible" | "custom_endpoint";

export type LLMChatMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

export type LLMChatRequest = {
  messages: LLMChatMessage[];
  model?: string;
  temperature?: number | null;
  stream?: boolean;
  taskType?: "chat" | "node_title" | "path_summary" | "daily_summary" | "search" | "term_extraction";
  providerConfigId?: string | null;
  conversation?: Pick<Conversation, "defaultProviderConfigId" | "defaultModelName"> | null;
  settings?: UserSettings | null;
};

export type LLMChatResponse = {
  text: string;
  rawResponse?: unknown;
  usage?: {
    inputTokens?: number;
    outputTokens?: number;
    totalTokens?: number;
  };
  providerConfigId?: string;
  model: string;
  status: "connected" | "mock_mode";
};

type ProviderLike = Pick<
  LLMProviderConfig,
  | "id"
  | "providerType"
  | "displayName"
  | "apiKeyEncryptedOrLocal"
  | "baseUrl"
  | "modelName"
  | "defaultTemperature"
  | "supportsStreaming"
  | "extraHeadersJson"
  | "isDefault"
  | "lastTestedAt"
  | "lastStatus"
  | "lastErrorMessage"
>;

export function maskApiKey(apiKey?: string | null) {
  if (!apiKey) return null;
  if (apiKey.length <= 8) return "****";
  return `${apiKey.slice(0, 3)}****${apiKey.slice(-4)}`;
}

export function serializeProviderConfig(config: ProviderLike) {
  return {
    ...config,
    apiKeyEncryptedOrLocal: config.apiKeyEncryptedOrLocal ? maskApiKey(config.apiKeyEncryptedOrLocal) : null,
  };
}

export function normalizeProviderType(providerType?: string | null): Exclude<LLMProviderType, "auto"> {
  if (providerType === "openai_compatible" || providerType === "custom_endpoint") return providerType;
  return "openai_official";
}

export function detectProviderType(input: { providerType?: string | null; apiKey?: string | null; baseUrl?: string | null; extraHeadersJson?: string | null }) {
  if (input.providerType && input.providerType !== "auto") return normalizeProviderType(input.providerType);
  if (input.extraHeadersJson && input.extraHeadersJson !== "{}") return "custom_endpoint";
  if (input.baseUrl?.trim()) return "openai_compatible";
  return "openai_official";
}

export function readStoredApiKey(config: Pick<LLMProviderConfig, "apiKeyEncryptedOrLocal">) {
  return config.apiKeyEncryptedOrLocal || null;
}

export async function writeStoredApiKey(apiKey?: string | null) {
  return apiKey?.trim() || null;
}

function parseHeaders(value?: string | null) {
  if (!value) return {};
  try {
    const parsed = JSON.parse(value);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return Object.fromEntries(Object.entries(parsed).map(([key, headerValue]) => [key, String(headerValue)]));
  } catch {
    return {};
  }
}

function trimTrailingSlash(value: string) {
  return value.replace(/\/+$/, "");
}

function chatCompletionsUrl(baseUrl?: string | null) {
  const base = trimTrailingSlash(baseUrl || "https://api.openai.com/v1");
  if (base.endsWith("/chat/completions")) return base;
  return `${base}/chat/completions`;
}

function responsesUrl(baseUrl?: string | null) {
  const base = trimTrailingSlash(baseUrl || "https://api.openai.com/v1");
  if (base.endsWith("/responses")) return base;
  return `${base}/responses`;
}

function compactResponsesOutput(data: unknown): string {
  const value = data as { output_text?: string; output?: Array<{ content?: Array<{ text?: string }> }> };
  if (typeof value.output_text === "string") return value.output_text.trim();
  const chunks = value.output
    ?.flatMap((item) => item.content ?? [])
    .map((content) => content.text)
    .filter(Boolean);
  return chunks?.join("\n").trim() || "";
}

function compactChatOutput(data: unknown): string {
  const value = data as { choices?: Array<{ message?: { content?: string } }>; output_text?: string };
  return value.choices?.[0]?.message?.content?.trim() || value.output_text?.trim() || "";
}

function usageFrom(data: unknown) {
  const value = data as {
    usage?: {
      prompt_tokens?: number;
      completion_tokens?: number;
      total_tokens?: number;
      input_tokens?: number;
      output_tokens?: number;
    };
  };
  if (!value.usage) return undefined;
  return {
    inputTokens: value.usage.input_tokens ?? value.usage.prompt_tokens,
    outputTokens: value.usage.output_tokens ?? value.usage.completion_tokens,
    totalTokens: value.usage.total_tokens,
  };
}

function mockAnswer(userMessage: string) {
  return [
    "Mock response because no LLM provider is configured.",
    "",
    `I received: ${userMessage}`,
    "",
    "Configure a provider on the directory page to enable live model responses.",
  ].join("\n");
}

function localTitle(userMessage: string) {
  const cleaned = userMessage
    .replace(/[?.!,;:，。！？；：]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const words = cleaned.split(" ").filter(Boolean);
  return (words.slice(0, 6).join(" ") || "Untitled node").slice(0, 80);
}

async function fetchJson(url: string, init: RequestInit) {
  const response = await fetch(url, init);
  const text = await response.text();
  const body = text ? JSON.parse(text) : {};

  if (!response.ok) {
    const message =
      (body as { error?: { message?: string }; message?: string }).error?.message ||
      (body as { message?: string }).message ||
      response.statusText;
    throw new Error(classifyProviderError(response.status, message));
  }

  return body;
}

function classifyProviderError(status: number, message: string) {
  if (status === 401 || status === 403) return `Invalid API key or permission denied: ${message}`;
  if (status === 404) return `Model unavailable or endpoint not found: ${message}`;
  if (status === 429) return `Insufficient balance, quota, or rate limit: ${message}`;
  if (status >= 500) return `Provider server error: ${message}`;
  return `Provider request failed (${status}): ${message}`;
}

async function callOpenAIResponses(config: ProviderLike, request: Required<Pick<LLMChatRequest, "messages">> & LLMChatRequest, apiKey: string) {
  const model = request.model || config.modelName;
  const data = await fetchJson(responsesUrl(config.baseUrl), {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      ...parseHeaders(config.extraHeadersJson),
    },
    body: JSON.stringify({
      model,
      input: request.messages,
      temperature: request.temperature ?? config.defaultTemperature ?? undefined,
      max_output_tokens: request.taskType === "search" ? 128 : undefined,
    }),
  });

  return {
    text: compactResponsesOutput(data),
    rawResponse: data,
    usage: usageFrom(data),
    providerConfigId: config.id,
    model,
    status: "connected" as const,
  };
}

async function callChatCompletions(config: ProviderLike, request: Required<Pick<LLMChatRequest, "messages">> & LLMChatRequest, apiKey: string) {
  const model = request.model || config.modelName;
  const data = await fetchJson(chatCompletionsUrl(config.baseUrl), {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      ...parseHeaders(config.extraHeadersJson),
    },
    body: JSON.stringify({
      model,
      messages: request.messages,
      temperature: request.temperature ?? config.defaultTemperature ?? undefined,
      max_tokens: request.taskType === "search" ? 64 : undefined,
      stream: false,
    }),
  });

  return {
    text: compactChatOutput(data),
    rawResponse: data,
    usage: usageFrom(data),
    providerConfigId: config.id,
    model,
    status: "connected" as const,
  };
}

async function getProviderConfig(request: LLMChatRequest) {
  if (request.providerConfigId) {
    return prisma.lLMProviderConfig.findUnique({ where: { id: request.providerConfigId } });
  }

  if (request.conversation?.defaultProviderConfigId) {
    return prisma.lLMProviderConfig.findUnique({ where: { id: request.conversation.defaultProviderConfigId } });
  }

  return prisma.lLMProviderConfig.findFirst({ where: { isDefault: true }, orderBy: { updatedAt: "desc" } });
}

function envProvider(settings?: UserSettings | null): ProviderLike | null {
  const apiKey = process.env.OPENAI_API_KEY || settings?.openaiApiKey;
  if (!apiKey) return null;
  return {
    id: "env-openai",
    providerType: "openai_official",
    displayName: "Environment OpenAI",
    apiKeyEncryptedOrLocal: apiKey,
    baseUrl: null,
    modelName: process.env.OPENAI_MODEL || settings?.defaultModel || "gpt-4.1-mini",
    defaultTemperature: 0.7,
    supportsStreaming: false,
    extraHeadersJson: "{}",
    isDefault: false,
    lastTestedAt: null,
    lastStatus: "connected",
    lastErrorMessage: null,
  };
}

export async function generateChatResponse(request: LLMChatRequest): Promise<LLMChatResponse> {
  const storedConfig = await getProviderConfig(request);
  const config = storedConfig || envProvider(request.settings);
  const modelOverride = request.conversation?.defaultModelName || request.model;

  if (!config || !readStoredApiKey(config)) {
    const lastUser = [...request.messages].reverse().find((message) => message.role === "user")?.content || "";
    return {
      text: mockAnswer(lastUser),
      model: modelOverride || "mock",
      status: "mock_mode",
    };
  }

  const normalizedRequest = {
    ...request,
    model: modelOverride || request.model || config.modelName,
    messages: request.messages,
  };
  const apiKey = readStoredApiKey(config)!;
  const providerType = normalizeProviderType(config.providerType);

  if (providerType === "openai_official") return callOpenAIResponses(config, normalizedRequest, apiKey);
  return callChatCompletions(config, normalizedRequest, apiKey);
}

export async function testProviderConfig(config: ProviderLike) {
  const apiKey = readStoredApiKey(config);
  if (!config.modelName?.trim()) return { status: "model_unavailable", error: "Model name is required." };
  if (normalizeProviderType(config.providerType) !== "openai_official" && !config.baseUrl?.trim()) {
    return { status: "base_url_unreachable", error: "Base URL is required for this provider type." };
  }
  if (!apiKey) return { status: "not_configured", error: "API key is required." };

  try {
    const response = await generateChatResponse({
      providerConfigId: config.id,
      messages: [{ role: "user", content: "Reply with exactly: ok" }],
      model: config.modelName,
      temperature: 0,
      taskType: "search",
    });
    const normalized = response.text.trim().toLowerCase().replace(/[."'`]/g, "");
    if (normalized !== "ok") return { status: "connected", error: null };
    return { status: "connected", error: null };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown provider error.";
    if (message.toLowerCase().includes("invalid api key")) return { status: "invalid_api_key", error: message };
    if (message.toLowerCase().includes("model unavailable")) return { status: "model_unavailable", error: message };
    if (message.toLowerCase().includes("endpoint")) return { status: "base_url_unreachable", error: message };
    if (message.toLowerCase().includes("quota") || message.toLowerCase().includes("balance")) return { status: "insufficient_balance_or_permission", error: message };
    return { status: "connection_failed", error: message };
  }
}

export async function setDefaultProviderConfig(id: string) {
  await prisma.$transaction([
    prisma.lLMProviderConfig.updateMany({ data: { isDefault: false } }),
    prisma.lLMProviderConfig.update({ where: { id }, data: { isDefault: true } }),
  ]);
}

export async function generateAssistantResponse(input: {
  settings: UserSettings;
  conversation: Pick<Conversation, "defaultProviderConfigId" | "defaultModelName">;
  systemPrompt: string;
  pathSummary?: string | null;
  recentMessages: LLMChatMessage[];
  userMessage: string;
}) {
  const messages: LLMChatMessage[] = [
    {
      role: "system",
      content: input.systemPrompt,
    },
  ];

  if (input.pathSummary) {
    messages.push({
      role: "user",
      content: `Current Path Memory:\n${input.pathSummary}`,
    });
  }

  messages.push(...input.recentMessages.slice(-10));
  messages.push({ role: "user", content: input.userMessage });

  return (await generateChatResponse({ messages, settings: input.settings, conversation: input.conversation, taskType: "chat" })).text;
}

export async function generateNodeTitle(input: {
  settings: UserSettings;
  conversation?: Pick<Conversation, "defaultProviderConfigId" | "defaultModelName"> | null;
  userMessage: string;
  assistantResponse: string;
}) {
  const response = await generateChatResponse({
    settings: input.settings,
    conversation: input.conversation,
    taskType: "node_title",
    messages: [
      {
        role: "user",
        content: `Create a concise noun phrase title for this dialogue turn.
Rules:
- Return only one title.
- Do not return a full sentence.
- Prefer technical terms.
- Use the same language as the user question.
- Maximum 8 words.
- Do not explain.

User question:
${input.userMessage}

AI answer:
${input.assistantResponse}`,
      },
    ],
  });

  if (response.status === "mock_mode") return localTitle(input.userMessage);
  return (response.text || input.userMessage).split("\n")[0].replace(/^["']|["']$/g, "").slice(0, 80);
}

export async function generatePathSummary(input: {
  settings: UserSettings;
  conversation?: Pick<Conversation, "defaultProviderConfigId" | "defaultModelName"> | null;
  path: ConversationNode[];
}) {
  const linear = input.path
    .map((node, index) => `Turn ${index + 1}\nUser: ${node.userMessage}\nAssistant: ${node.assistantResponse}`)
    .join("\n\n");

  return (
    await generateChatResponse({
      settings: input.settings,
      conversation: input.conversation,
      taskType: "path_summary",
      messages: [
        {
          role: "user",
          content: `Summarize the following root-to-current-node dialogue path.
Rules:
- This summary will be used as path memory for later model calls.
- Summarize only this path, not sibling branches.
- Preserve the user's goal, key concepts, important conclusions, unresolved questions, and constraints.
- Be compact but useful.
- Use the same language as the conversation.

Current path dialogue:
${linear}`,
        },
      ],
    })
  ).text;
}

export async function generateDailySummary(input: {
  settings: UserSettings;
  conversation?: Pick<Conversation, "defaultProviderConfigId" | "defaultModelName"> | null;
  summaryDate: string;
  changeEvents: string;
  changedNodes: ConversationNode[];
  allNodes: ConversationNode[];
  previousSummaries?: string;
}) {
  const changed = input.changedNodes
    .map((node) => `${node.id}: ${node.nodeTitle}\nUser: ${node.userMessage}\nAssistant: ${node.assistantResponse}`)
    .join("\n\n");
  const allNodes = input.allNodes.map((node) => `${node.id}: ${node.nodeTitle} parent=${node.parentId || "root"}`).join("\n");

  return (
    await generateChatResponse({
      settings: input.settings,
      conversation: input.conversation,
      taskType: "daily_summary",
      messages: [
        {
          role: "user",
          content: `Create a daily Research Log for this conversation tree.
Rules:
- Do not overwrite previous summaries.
- Only summarize changes from the target date.
- Use exactly these section headings:
  1. New / Edited Nodes
  2. Core Research Questions
  3. Key Concepts and Technical Points
  4. Understandings / Tentative Conclusions
  5. Open Questions
  6. Next Steps
  7. Referenced Nodes
- Mention node ids and node titles when they matter.
- Keep the log factual and compact.
- Use the same language as the conversation when possible.

Target date:
${input.summaryDate}

Change events:
${input.changeEvents}

Changed nodes:
${changed || "None"}

Current complete node list:
${allNodes || "None"}

Previous daily summaries, optional:
${input.previousSummaries || "None"}`,
        },
      ],
    })
  ).text;
}
