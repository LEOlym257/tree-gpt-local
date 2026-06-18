import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { serializeProviderConfig } from "@/lib/llm";
import { rebuildTreeSearchIndex } from "@/lib/search-index";

function parseList(value: string | null | undefined) {
  if (!value) return [];
  try {
    return JSON.parse(value);
  } catch {
    return [];
  }
}

function serializeNodeTerms(node: { extractedTermsJson?: string; summaryTermsJson?: string }) {
  return {
    extractedTerms: parseList(node.extractedTermsJson),
    summaryTerms: parseList(node.summaryTermsJson),
  };
}

export async function GET(_: Request, context: { params: Promise<{ treeId: string }> }) {
  const { treeId } = await context.params;
  const tree = await prisma.conversation.findUnique({
    where: { id: treeId },
    include: {
      defaultProviderConfig: true,
      nodes: { where: { isArchived: false }, orderBy: [{ orderIndex: "asc" }, { createdAt: "asc" }] },
      dailySummaries: { orderBy: { summaryDate: "desc" } },
    },
  });

  if (!tree) return NextResponse.json({ error: "Tree not found" }, { status: 404 });
  return NextResponse.json({
    ...tree,
    defaultProviderConfig: tree.defaultProviderConfig ? serializeProviderConfig(tree.defaultProviderConfig) : null,
    nodes: tree.nodes.map((node) => ({ ...node, ...serializeNodeTerms(node) })),
    dailySummaries: tree.dailySummaries.map((summary) => ({
      ...summary,
      referencedNodeIds: parseList(summary.referencedNodeIds),
      changedNodeIds: parseList(summary.changedNodeIds),
    })),
  });
}

export async function PATCH(request: Request, context: { params: Promise<{ treeId: string }> }) {
  const { treeId } = await context.params;
  const body = await request.json();
  const tree = await prisma.conversation.update({
    where: { id: treeId },
    data: {
      name: body.name,
      description: body.description,
      defaultSystemPrompt: body.defaultSystemPrompt,
      defaultLanguage: body.defaultLanguage,
      defaultProviderConfigId: body.defaultProviderConfigId === undefined ? undefined : body.defaultProviderConfigId || null,
      defaultModelName: body.defaultModelName === undefined ? undefined : body.defaultModelName || null,
    },
  });

  await rebuildTreeSearchIndex(treeId);

  return NextResponse.json(tree);
}

export async function DELETE(_: Request, context: { params: Promise<{ treeId: string }> }) {
  const { treeId } = await context.params;
  const tree = await prisma.conversation.update({
    where: { id: treeId },
    data: { archivedAt: new Date() },
  });

  await rebuildTreeSearchIndex(treeId);

  return NextResponse.json(tree);
}
