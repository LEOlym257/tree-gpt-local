import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { recordEvent } from "@/lib/events";
import { getUserSettings } from "@/lib/settings";
import { generateNodeTitle } from "@/lib/openai";

export async function POST(_: Request, context: { params: Promise<{ nodeId: string }> }) {
  const { nodeId } = await context.params;
  const node = await prisma.conversationNode.findUnique({ where: { id: nodeId } });
  if (!node) return NextResponse.json({ error: "Node not found" }, { status: 404 });

  const settings = await getUserSettings();
  const nodeTitle = await generateNodeTitle(settings, node.userMessage, node.assistantResponse);
  const updated = await prisma.conversationNode.update({ where: { id: nodeId }, data: { nodeTitle } });
  await recordEvent({
    conversationId: node.conversationId,
    nodeId,
    eventType: "node_title_regenerated",
    eventPayload: { oldTitle: node.nodeTitle, newTitle: nodeTitle },
  });

  return NextResponse.json(updated);
}
