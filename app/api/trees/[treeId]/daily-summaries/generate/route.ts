import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { recordEvent } from "@/lib/events";
import { getUserSettings } from "@/lib/settings";
import { generateDailySummary } from "@/lib/llm";

function dayBounds(date: string) {
  return {
    start: new Date(`${date}T00:00:00.000+08:00`),
    end: new Date(`${date}T23:59:59.999+08:00`),
  };
}

export async function POST(request: Request, context: { params: Promise<{ treeId: string }> }) {
  const { treeId } = await context.params;
  const body = await request.json().catch(() => ({}));
  const summaryDate = body.summaryDate || new Date().toISOString().slice(0, 10);
  const settings = await getUserSettings();
  const { start, end } = dayBounds(summaryDate);

  const [events, allNodes, previousSummaries, conversation] = await Promise.all([
    prisma.conversationChangeEvent.findMany({
      where: { conversationId: treeId, createdAt: { gte: start, lte: end } },
      orderBy: { createdAt: "asc" },
    }),
    prisma.conversationNode.findMany({
      where: { conversationId: treeId, isArchived: false },
      orderBy: [{ createdAt: "asc" }],
    }),
    prisma.dailySummary.findMany({
      where: { conversationId: treeId },
      orderBy: { summaryDate: "desc" },
      take: 3,
    }),
    prisma.conversation.findUnique({ where: { id: treeId } }),
  ]);
  if (!conversation) return NextResponse.json({ error: "Tree not found" }, { status: 404 });

  const changedIds = [...new Set(events.map((event) => event.nodeId).filter(Boolean) as string[])];
  const changedNodes = allNodes.filter((node) => changedIds.includes(node.id));
  const eventText = events
    .map((event) => `${event.createdAt.toISOString()} ${event.eventType} node=${event.nodeId || "none"} ${event.eventPayload || ""}`)
    .join("\n");

  const content = await generateDailySummary({
    settings,
    conversation,
    summaryDate,
    changeEvents: eventText || "No tracked events for this date.",
    changedNodes,
    allNodes,
    previousSummaries: previousSummaries.map((summary) => `${summary.summaryDate}\n${summary.content}`).join("\n\n"),
  });

  const summary = await prisma.dailySummary.create({
    data: {
      conversationId: treeId,
      summaryDate,
      content,
      timezone: settings.timezone,
      referencedNodeIds: JSON.stringify(allNodes.map((node) => node.id)),
      changedNodeIds: JSON.stringify(changedIds),
    },
  });

  await recordEvent({
    conversationId: treeId,
    eventType: "daily_summary_generated",
    eventPayload: { summaryDate, summaryId: summary.id },
  });
  await prisma.conversation.update({ where: { id: treeId }, data: { lastDailySummaryId: summary.id } });

  return NextResponse.json(
    {
      ...summary,
      referencedNodeIds: allNodes.map((node) => node.id),
      changedNodeIds: changedIds,
    },
    { status: 201 },
  );
}
