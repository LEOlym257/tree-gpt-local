import type { Conversation, ConversationNode, DailySummary, LLMProviderConfig } from "@prisma/client";
import { prisma } from "@/lib/db";
import { serializeProviderConfig } from "@/lib/llm";
import type { ProviderConfigDto, TreeSummary } from "@/types/app";

const STOP_WORDS = new Set([
  "a",
  "an",
  "and",
  "are",
  "as",
  "at",
  "be",
  "br",
  "by",
  "for",
  "from",
  "has",
  "how",
  "in",
  "is",
  "it",
  "of",
  "on",
  "or",
  "that",
  "the",
  "this",
  "to",
  "was",
  "what",
  "with",
  "you",
  "your",
  "吗",
  "的",
  "了",
  "和",
  "是",
  "在",
  "我",
  "我们",
  "这个",
  "一下",
]);

type SearchableTree = Conversation & {
  defaultProviderConfig?: LLMProviderConfig | null;
  searchIndex?: {
    treeNameTermsJson: string;
    nodeTitleTermsJson: string;
    nodeConceptTermsJson: string;
    dailySummaryTermsJson: string;
    pathSummaryTermsJson: string;
  } | null;
  nodes: Pick<
    ConversationNode,
    "id" | "nodeTitle" | "briefNote" | "createdAt" | "isArchived" | "extractedTermsJson" | "summaryTermsJson"
  >[];
  dailySummaries: Pick<DailySummary, "summaryDate" | "generatedAt">[];
};

export function parseJsonList(value?: string | null): string[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((item) => typeof item === "string") : [];
  } catch {
    return [];
  }
}

function cleanTerm(value: string) {
  return value
    .toLowerCase()
    .replace(/[_/\\|]+/g, " ")
    .replace(/[^\p{L}\p{N}\s.-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function extractTerms(input: Array<string | null | undefined>, maxTerms = 80) {
  const terms = new Map<string, number>();
  const add = (term: string, weight = 1) => {
    const cleaned = cleanTerm(term);
    if (!cleaned || STOP_WORDS.has(cleaned) || cleaned.length < 2) return;
    terms.set(cleaned, (terms.get(cleaned) ?? 0) + weight);
  };

  for (const text of input) {
    if (!text) continue;
    const cleaned = cleanTerm(text);
    for (const phrase of cleaned.match(/[\p{L}\p{N}][\p{L}\p{N} .-]{1,48}/gu) ?? []) {
      const trimmed = phrase.trim();
      if (trimmed.includes(" ") && trimmed.length <= 48) add(trimmed, 3);
    }
    for (const token of cleaned.split(/\s+/)) add(token, token.length > 3 ? 2 : 1);
  }

  return [...terms.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, maxTerms)
    .map(([term]) => term);
}

function stringifyTerms(terms: string[]) {
  return JSON.stringify([...new Set(terms)].slice(0, 120));
}

function includesTerm(value: string, queryTerm: string) {
  return value.includes(queryTerm) || queryTerm.includes(value);
}

function scoreTerms(source: string[], queryTerms: string[], weight: number) {
  let score = 0;
  const matched: string[] = [];
  for (const queryTerm of queryTerms) {
    for (const sourceTerm of source) {
      if (includesTerm(sourceTerm, queryTerm)) {
        score += weight;
        matched.push(sourceTerm);
        break;
      }
    }
  }
  return { score, matched };
}

function serializeTree(tree: SearchableTree, searchMeta?: Partial<TreeSummary>) {
  const activeNodes = tree.nodes.filter((node) => !node.isArchived);
  const latestNode = [...activeNodes].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
  const index = tree.searchIndex;
  const topConceptTerms = index
    ? [
        ...parseJsonList(index.nodeConceptTermsJson),
        ...parseJsonList(index.dailySummaryTermsJson),
        ...parseJsonList(index.pathSummaryTermsJson),
      ].slice(0, 8)
    : [];
  const providerSource = tree.defaultProviderConfig ?? null;
  const provider = providerSource ? serializeProviderConfig(providerSource) : null;
  const providerDto =
    provider && providerSource
      ? ({
          ...provider,
          providerType: provider.providerType as ProviderConfigDto["providerType"],
          createdAt: providerSource.createdAt.toISOString(),
          updatedAt: providerSource.updatedAt.toISOString(),
          lastTestedAt: providerSource.lastTestedAt?.toISOString() ?? null,
        } satisfies ProviderConfigDto)
      : null;

  return {
    id: tree.id,
    name: tree.name,
    title: tree.title,
    description: tree.description,
    createdAt: tree.createdAt.toISOString(),
    updatedAt: tree.updatedAt.toISOString(),
    archivedAt: tree.archivedAt?.toISOString() ?? null,
    defaultSystemPrompt: tree.defaultSystemPrompt,
    defaultLanguage: tree.defaultLanguage,
    defaultProviderConfigId: tree.defaultProviderConfigId,
    defaultModelName: tree.defaultModelName,
    defaultProviderConfig: providerDto,
    nodeCount: activeNodes.length || tree.nodeCount,
    lastNodeId: tree.lastNodeId,
    latestNodeTitle: latestNode?.nodeTitle ?? null,
    lastDailySummaryId: tree.lastDailySummaryId,
    lastDailySummary: tree.dailySummaries[0]
      ? {
          summaryDate: tree.dailySummaries[0].summaryDate,
          generatedAt: tree.dailySummaries[0].generatedAt.toISOString(),
        }
      : null,
    topConceptTerms,
    ...searchMeta,
  } satisfies TreeSummary;
}

export async function rebuildTreeSearchIndex(conversationId: string) {
  const tree = await prisma.conversation.findUnique({
    where: { id: conversationId },
    include: {
      nodes: { where: { isArchived: false } },
      dailySummaries: true,
      pathSummaries: true,
    },
  });
  if (!tree) return null;

  const nodeUpdates = tree.nodes.map((node) => {
    const nodeTerms = extractTerms([node.nodeTitle, node.briefNote, node.userMessage, node.assistantResponse], 60);
    const summaryTerms = extractTerms(
      tree.dailySummaries
        .filter((summary) => parseJsonList(summary.changedNodeIds).includes(node.id) || parseJsonList(summary.referencedNodeIds).includes(node.id))
        .map((summary) => summary.content),
      40,
    );
    return prisma.conversationNode.update({
      where: { id: node.id },
      data: {
        extractedTermsJson: stringifyTerms(nodeTerms),
        summaryTermsJson: stringifyTerms(summaryTerms),
      },
    });
  });

  if (nodeUpdates.length) await prisma.$transaction(nodeUpdates);

  const nodeTitleTerms = extractTerms(tree.nodes.map((node) => node.nodeTitle), 80);
  const nodeConceptTerms = extractTerms(
    tree.nodes.flatMap((node) => [node.nodeTitle, node.briefNote, node.userMessage, node.assistantResponse]),
    120,
  );
  const dailySummaryTerms = extractTerms(tree.dailySummaries.map((summary) => summary.content), 120);
  const pathSummaryTerms = extractTerms(tree.pathSummaries.map((summary) => summary.content), 120);
  const treeNameTerms = extractTerms([tree.name, tree.title, tree.description], 60);

  return prisma.treeSearchIndex.upsert({
    where: { conversationId },
    update: {
      treeNameTermsJson: stringifyTerms(treeNameTerms),
      nodeTitleTermsJson: stringifyTerms(nodeTitleTerms),
      nodeConceptTermsJson: stringifyTerms(nodeConceptTerms),
      dailySummaryTermsJson: stringifyTerms(dailySummaryTerms),
      pathSummaryTermsJson: stringifyTerms(pathSummaryTerms),
    },
    create: {
      conversationId,
      treeNameTermsJson: stringifyTerms(treeNameTerms),
      nodeTitleTermsJson: stringifyTerms(nodeTitleTerms),
      nodeConceptTermsJson: stringifyTerms(nodeConceptTerms),
      dailySummaryTermsJson: stringifyTerms(dailySummaryTerms),
      pathSummaryTermsJson: stringifyTerms(pathSummaryTerms),
    },
  });
}

export async function rebuildAllTreeSearchIndexes() {
  const trees = await prisma.conversation.findMany({ select: { id: true } });
  const results = [];
  for (const tree of trees) {
    results.push(await rebuildTreeSearchIndex(tree.id));
  }
  return results.filter(Boolean);
}

export async function listTreeSummaries() {
  const trees = await prisma.conversation.findMany({
    where: { archivedAt: null },
    orderBy: { updatedAt: "desc" },
    include: {
      defaultProviderConfig: true,
      searchIndex: true,
      nodes: {
        select: {
          id: true,
          nodeTitle: true,
          briefNote: true,
          createdAt: true,
          isArchived: true,
          extractedTermsJson: true,
          summaryTermsJson: true,
        },
        orderBy: { createdAt: "desc" },
      },
      dailySummaries: { select: { summaryDate: true, generatedAt: true }, orderBy: { generatedAt: "desc" }, take: 1 },
    },
  });
  return trees.map((tree) => serializeTree(tree));
}

export async function searchTrees(query: string) {
  const q = query.trim();
  if (!q) return listTreeSummaries();
  const queryTerms = extractTerms([q], 20);
  if (!queryTerms.length) return [];

  const trees = await prisma.conversation.findMany({
    where: { archivedAt: null },
    orderBy: { updatedAt: "desc" },
    include: {
      defaultProviderConfig: true,
      searchIndex: true,
      nodes: {
        select: {
          id: true,
          nodeTitle: true,
          briefNote: true,
          createdAt: true,
          isArchived: true,
          extractedTermsJson: true,
          summaryTermsJson: true,
        },
      },
      dailySummaries: { select: { summaryDate: true, generatedAt: true }, orderBy: { generatedAt: "desc" }, take: 1 },
    },
  });

  return trees
    .map((tree) => {
      const index = tree.searchIndex;
      const treeTerms = index ? parseJsonList(index.treeNameTermsJson) : extractTerms([tree.name, tree.title, tree.description]);
      const titleTerms = index ? parseJsonList(index.nodeTitleTermsJson) : extractTerms(tree.nodes.map((node) => node.nodeTitle));
      const conceptTerms = index
        ? parseJsonList(index.nodeConceptTermsJson)
        : tree.nodes.flatMap((node) => parseJsonList(node.extractedTermsJson));
      const summaryTerms = index ? parseJsonList(index.dailySummaryTermsJson) : tree.nodes.flatMap((node) => parseJsonList(node.summaryTermsJson));
      const pathTerms = index ? parseJsonList(index.pathSummaryTermsJson) : [];

      const treeScore = scoreTerms(treeTerms, queryTerms, 12);
      const titleScore = scoreTerms(titleTerms, queryTerms, 9);
      const conceptScore = scoreTerms(conceptTerms, queryTerms, 5);
      const summaryScore = scoreTerms(summaryTerms, queryTerms, 3);
      const pathScore = scoreTerms(pathTerms, queryTerms, 3);

      const matchedNodeTitles = tree.nodes
        .filter((node) => {
          const terms = [...extractTerms([node.nodeTitle, node.briefNote], 20), ...parseJsonList(node.extractedTermsJson), ...parseJsonList(node.summaryTermsJson)];
          return queryTerms.some((queryTerm) => terms.some((term) => includesTerm(term, queryTerm)));
        })
        .slice(0, 5)
        .map((node) => node.nodeTitle);

      const score = treeScore.score + titleScore.score + conceptScore.score + summaryScore.score + pathScore.score;
      const matchedTerms = [
        ...treeScore.matched,
        ...titleScore.matched,
        ...conceptScore.matched,
        ...summaryScore.matched,
        ...pathScore.matched,
      ].slice(0, 10);
      const reason =
        matchedNodeTitles.length > 0
          ? `Matched ${matchedNodeTitles.length} node title/concept signal${matchedNodeTitles.length > 1 ? "s" : ""}.`
          : matchedTerms.length > 0
            ? `Matched structured terms: ${[...new Set(matchedTerms)].slice(0, 4).join(", ")}.`
            : "";

      return serializeTree(tree, {
        searchScore: score,
        searchReason: reason,
        matchedNodeTitles,
        matchedTerms: [...new Set(matchedTerms)],
        topConceptTerms: [...new Set([...conceptTerms, ...summaryTerms, ...pathTerms])].slice(0, 8),
      });
    })
    .filter((tree) => (tree.searchScore ?? 0) > 0)
    .sort((a, b) => (b.searchScore ?? 0) - (a.searchScore ?? 0) || new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
    .slice(0, 50);
}

export function formatEventLog(events: Array<{ createdAt: Date; eventType: string; nodeId: string | null; eventPayload: string | null }>) {
  return events
    .map((event) => `${event.createdAt.toISOString()} ${event.eventType} node=${event.nodeId || "none"} ${event.eventPayload || ""}`)
    .join("\n");
}
