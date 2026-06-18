import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { recordEvent } from "@/lib/events";
import { rebuildTreeSearchIndex } from "@/lib/search-index";

export async function GET(_: Request, context: { params: Promise<{ nodeId: string }> }) {
  const { nodeId } = await context.params;
  const node = await prisma.conversationNode.findUnique({
    where: { id: nodeId },
    include: { parent: true, children: true, changeEvents: true },
  });
  if (!node) return NextResponse.json({ error: "Node not found" }, { status: 404 });
  return NextResponse.json(node);
}

export async function PATCH(request: Request, context: { params: Promise<{ nodeId: string }> }) {
  const { nodeId } = await context.params;
  const body = await request.json();
  const existing = await prisma.conversationNode.findUnique({ where: { id: nodeId } });
  if (!existing) return NextResponse.json({ error: "Node not found" }, { status: 404 });

  const node = await prisma.conversationNode.update({
    where: { id: nodeId },
    data: {
      userMessage: body.userMessage,
      assistantResponse: body.assistantResponse,
      nodeTitle: body.nodeTitle,
      briefNote: body.briefNote,
    },
  });

  await prisma.pathSummary.updateMany({
    where: { conversationId: node.conversationId },
    data: { isStale: true },
  });
  await recordEvent({ conversationId: node.conversationId, nodeId, eventType: "node_edited" });
  if (body.nodeTitle && body.nodeTitle !== existing.nodeTitle) {
    await recordEvent({
      conversationId: node.conversationId,
      nodeId,
      eventType: "node_title_changed",
      eventPayload: { oldTitle: existing.nodeTitle, newTitle: body.nodeTitle },
    });
  }
  await rebuildTreeSearchIndex(node.conversationId);

  return NextResponse.json(node);
}
