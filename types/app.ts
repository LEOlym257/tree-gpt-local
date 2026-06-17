export type TreeSummary = {
  id: string;
  name: string;
  title?: string | null;
  description?: string | null;
  createdAt: string;
  updatedAt: string;
  archivedAt?: string | null;
  defaultSystemPrompt?: string | null;
  defaultLanguage?: string | null;
  nodeCount: number;
  lastNodeId?: string | null;
  lastDailySummaryId?: string | null;
  lastDailySummary?: { summaryDate: string; generatedAt: string } | null;
};

export type ConversationNodeDto = {
  id: string;
  conversationId: string;
  parentId: string | null;
  userMessage: string;
  assistantResponse: string;
  nodeTitle: string;
  briefNote: string | null;
  createdAt: string;
  updatedAt: string;
  orderIndex: number;
  isArchived: boolean;
};

export type DailySummaryDto = {
  id: string;
  conversationId: string;
  summaryDate: string;
  content: string;
  generatedAt: string;
  referencedNodeIds: string[];
  changedNodeIds: string[];
};

export type SettingsDto = {
  id: string;
  defaultSystemPrompt?: string | null;
  defaultLanguage: string;
  defaultModel: string;
  timezone: string;
  summaryGenerationTime: string;
  openaiApiKey?: string | null;
};
