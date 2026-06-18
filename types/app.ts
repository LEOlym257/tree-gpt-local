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
  defaultProviderConfigId?: string | null;
  defaultModelName?: string | null;
  defaultProviderConfig?: ProviderConfigDto | null;
  nodeCount: number;
  lastNodeId?: string | null;
  latestNodeTitle?: string | null;
  lastDailySummaryId?: string | null;
  lastDailySummary?: { summaryDate: string; generatedAt: string } | null;
  searchScore?: number;
  searchReason?: string;
  matchedNodeTitles?: string[];
  matchedTerms?: string[];
  topConceptTerms?: string[];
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
  extractedTermsJson?: string;
  summaryTermsJson?: string;
  extractedTerms?: string[];
  summaryTerms?: string[];
};

export type DailySummaryDto = {
  id: string;
  conversationId: string;
  summaryDate: string;
  content: string;
  generatedAt: string;
  referencedNodeIds: string[];
  changedNodeIds: string[];
  summaryStatus?: string;
  revisions?: DailySummaryRevisionDto[];
};

export type DailySummaryRevisionDto = {
  id: string;
  dailySummaryId: string;
  content: string;
  revisionNumber: number;
  reason?: string | null;
  createdAt: string;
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

export type ProviderConfigDto = {
  id: string;
  providerType: "openai_official" | "openai_compatible" | "custom_endpoint";
  displayName: string;
  apiKeyEncryptedOrLocal?: string | null;
  baseUrl?: string | null;
  modelName: string;
  defaultTemperature?: number | null;
  supportsStreaming: boolean;
  extraHeadersJson: string;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
  lastTestedAt?: string | null;
  lastStatus: string;
  lastErrorMessage?: string | null;
};
