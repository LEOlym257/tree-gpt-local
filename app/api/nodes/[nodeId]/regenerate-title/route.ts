import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { recordEvent } from "@/lib/events";
import { getUserSettings } from "@/lib/settings";
import { generateNodeTitle } from "@/lib/llm";
import { rebuildTreeSearchIndex } from "@/lib/search-index";

export async function POST(_: Request, context: { params: Promise<{ nodeId: string }> }) {
  const { nodeId } = await context.params;
  const node = await prisma.conversationNode.findUnique({ where: { id: nodeId }, include: { conversation: true } });
  if (!node) return NextResponse.json({ error: "Node not found" }, { status: 404 });

  const settings = await getUserSettings();
  const nodeTitle = await generateNodeTitle({
    settings,
    conversation: node.conversation,
    userMessage: node.userMessage,
    assistantResponse: node.assistantResponse,
  });
  const updated = await prisma.conversationNode.update({ where: { id: nodeId }, data: { nodeTitle } });
  await recordEvent({
    conversationId: node.conversationId,
    nodeId,
    eventType: "node_title_regenerated",
    eventPayload: { oldTitle: node.nodeTitle, newTitle: nodeTitle },
  });
  await rebuildTreeSearchIndex(node.conversationId);

  return NextResponse.json(updated);
}
