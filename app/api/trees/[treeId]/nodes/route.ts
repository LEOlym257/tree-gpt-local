import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { recordEvent } from "@/lib/events";
import { getUserSettings } from "@/lib/settings";
import { generateAssistantResponse, generateNodeTitle, generatePathSummary } from "@/lib/llm";
import { rebuildTreeSearchIndex } from "@/lib/search-index";
import { getPathToNode, pathToMessages } from "@/lib/tree";

export async function GET(_: Request, context: { params: Promise<{ treeId: string }> }) {
  const { treeId } = await context.params;
  const nodes = await prisma.conversationNode.findMany({
    where: { conversationId: treeId, isArchived: false },
    orderBy: [{ orderIndex: "asc" }, { createdAt: "asc" }],
  });
  return NextResponse.json(nodes);
}

export async function POST(request: Request, context: { params: Promise<{ treeId: string }> }) {
  const { treeId } = await context.params;
  const body = await request.json();
  const userMessage = String(body.userMessage || "").trim();
  const parentId = body.parentId || null;
  if (!userMessage) return NextResponse.json({ error: "Message is required" }, { status: 400 });

  const [settings, conversation] = await Promise.all([
    getUserSettings(),
    prisma.conversation.findUnique({ where: { id: treeId } }),
  ]);
  if (!conversation) return NextResponse.json({ error: "Tree not found" }, { status: 404 });

  const path = parentId ? await getPathToNode(parentId) : [];
  let pathSummary = parentId
    ? await prisma.pathSummary.findUnique({ where: { conversationId_leafNodeId: { conversationId: treeId, leafNodeId: parentId } } })
    : null;

  if (parentId && (!pathSummary || pathSummary.isStale)) {
    const content = await generatePathSummary({ settings, conversation, path });
    pathSummary = await prisma.pathSummary.upsert({
      where: { conversationId_leafNodeId: { conversationId: treeId, leafNodeId: parentId } },
      update: { content, isStale: false, referencedNodeIds: JSON.stringify(path.map((node) => node.id)) },
      create: { conversationId: treeId, leafNodeId: parentId, content, referencedNodeIds: JSON.stringify(path.map((node) => node.id)) },
    });
    await recordEvent({ conversationId: treeId, nodeId: parentId, eventType: "path_summary_generated" });
  }

  const systemPrompt =
    conversation.defaultSystemPrompt ||
    settings.defaultSystemPrompt ||
    "You are a helpful assistant. Keep context precise and answer clearly.";
  const assistantResponse = await generateAssistantResponse({
    settings,
    conversation,
    systemPrompt,
    pathSummary: pathSummary?.content,
    recentMessages: pathToMessages(path),
    userMessage,
  });
  const nodeTitle = await generateNodeTitle({ settings, conversation, userMessage, assistantResponse });
  const siblingCount = await prisma.conversationNode.count({ where: { conversationId: treeId, parentId } });

  const node = await prisma.conversationNode.create({
    data: {
      conversationId: treeId,
      parentId,
      userMessage,
      assistantResponse,
      nodeTitle,
      orderIndex: siblingCount,
    },
  });

  await recordEvent({ conversationId: treeId, nodeId: node.id, eventType: "node_created", eventPayload: { parentId } });
  if (parentId) {
    const childCount = await prisma.conversationNode.count({ where: { conversationId: treeId, parentId } });
    await recordEvent({
      conversationId: treeId,
      nodeId: node.id,
      eventType: childCount > 1 ? "branch_created" : "conversation_continued",
      eventPayload: { parentId },
    });
  }

  const newPath = parentId ? [...path, node] : [node];
  const newSummaryContent = await generatePathSummary({ settings, conversation, path: newPath });
  await prisma.pathSummary.upsert({
    where: { conversationId_leafNodeId: { conversationId: treeId, leafNodeId: node.id } },
    update: { content: newSummaryContent, isStale: false, referencedNodeIds: JSON.stringify(newPath.map((item) => item.id)) },
    create: { conversationId: treeId, leafNodeId: node.id, content: newSummaryContent, referencedNodeIds: JSON.stringify(newPath.map((item) => item.id)) },
  });

  await prisma.conversation.update({
    where: { id: treeId },
    data: { nodeCount: { increment: 1 }, lastNodeId: node.id },
  });
  await rebuildTreeSearchIndex(treeId);

  return NextResponse.json(node, { status: 201 });
}
