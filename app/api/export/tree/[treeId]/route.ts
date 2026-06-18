import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { serializeProviderConfig } from "@/lib/llm";

export async function GET(_: Request, context: { params: Promise<{ treeId: string }> }) {
  const { treeId } = await context.params;
  const [conversation, nodes, changeEvents, pathSummaries, dailySummaries, userSettings, providerConfigs] = await Promise.all([
    prisma.conversation.findUnique({ where: { id: treeId } }),
    prisma.conversationNode.findMany({ where: { conversationId: treeId } }),
    prisma.conversationChangeEvent.findMany({ where: { conversationId: treeId } }),
    prisma.pathSummary.findMany({ where: { conversationId: treeId } }),
    prisma.dailySummary.findMany({ where: { conversationId: treeId }, include: { revisions: true } }),
    prisma.userSettings.findFirst(),
    prisma.lLMProviderConfig.findMany(),
  ]);

  return NextResponse.json({
    conversation,
    nodes,
    changeEvents,
    pathSummaries,
    dailySummaries,
    userSettings: userSettings ? { ...userSettings, openaiApiKey: userSettings.openaiApiKey ? "[redacted]" : null } : null,
    providerConfigs: providerConfigs.map(serializeProviderConfig),
  });
}
