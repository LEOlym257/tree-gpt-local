import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { recordEvent } from "@/lib/events";
import { getUserSettings } from "@/lib/settings";
import { generatePathSummary } from "@/lib/llm";
import { rebuildTreeSearchIndex } from "@/lib/search-index";
import { getPathToNode } from "@/lib/tree";

export async function POST(request: Request) {
  const body = await request.json();
  const leafNodeId = body.leafNodeId;
  if (!leafNodeId) return NextResponse.json({ error: "leafNodeId is required" }, { status: 400 });
  const path = await getPathToNode(leafNodeId);
  const leaf = path[path.length - 1];
  if (!leaf) return NextResponse.json({ error: "Node not found" }, { status: 404 });

  const [settings, conversation] = await Promise.all([
    getUserSettings(),
    prisma.conversation.findUnique({ where: { id: leaf.conversationId } }),
  ]);
  const content = await generatePathSummary({ settings, conversation, path });
  const summary = await prisma.pathSummary.upsert({
    where: { conversationId_leafNodeId: { conversationId: leaf.conversationId, leafNodeId } },
    update: { content, isStale: false, versionNumber: { increment: 1 }, referencedNodeIds: JSON.stringify(path.map((node) => node.id)) },
    create: { conversationId: leaf.conversationId, leafNodeId, content, referencedNodeIds: JSON.stringify(path.map((node) => node.id)) },
  });
  await recordEvent({ conversationId: leaf.conversationId, nodeId: leafNodeId, eventType: "path_summary_updated" });
  await rebuildTreeSearchIndex(leaf.conversationId);

  return NextResponse.json(summary);
}
