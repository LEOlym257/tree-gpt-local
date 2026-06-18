import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { recordEvent } from "@/lib/events";
import { getUserSettings } from "@/lib/settings";
import { generateDailySummary } from "@/lib/llm";
import { formatEventLog, rebuildTreeSearchIndex } from "@/lib/search-index";

function dayBounds(date: string) {
  return {
    start: new Date(`${date}T00:00:00.000+08:00`),
    end: new Date(`${date}T23:59:59.999+08:00`),
  };
}

export async function POST(request: Request, context: { params: Promise<{ treeId: string; summaryId: string }> }) {
  const { treeId, summaryId } = await context.params;
  const body = await request.json().catch(() => ({}));
  const reason = String(body.reason || "Manual revision").trim();
  const correctionNote = String(body.correctionNote || "").trim();
  const regenerate = Boolean(body.regenerate);

  const [summary, conversation, settings, revisionCount] = await Promise.all([
    prisma.dailySummary.findUnique({ where: { id: summaryId } }),
    prisma.conversation.findUnique({ where: { id: treeId } }),
    getUserSettings(),
    prisma.dailySummaryRevision.count({ where: { dailySummaryId: summaryId } }),
  ]);
  if (!summary || summary.conversationId !== treeId) return NextResponse.json({ error: "Daily summary not found" }, { status: 404 });
  if (!conversation) return NextResponse.json({ error: "Tree not found" }, { status: 404 });

  let content = correctionNote
    ? [`Correction Note`, `Reason: ${reason}`, "", correctionNote, "", `Original Summary`, summary.content].join("\n")
    : summary.content;

  if (regenerate) {
    const { start, end } = dayBounds(summary.summaryDate);
    const [events, allNodes, previousSummaries] = await Promise.all([
      prisma.conversationChangeEvent.findMany({
        where: { conversationId: treeId, createdAt: { gte: start, lte: end } },
        orderBy: { createdAt: "asc" },
      }),
      prisma.conversationNode.findMany({ where: { conversationId: treeId, isArchived: false }, orderBy: [{ createdAt: "asc" }] }),
      prisma.dailySummary.findMany({ where: { conversationId: treeId, id: { not: summary.id } }, orderBy: { summaryDate: "desc" }, take: 3 }),
    ]);
    const changedIds = [...new Set(events.map((event) => event.nodeId).filter(Boolean) as string[])];
    const changedNodes = allNodes.filter((node) => changedIds.includes(node.id));
    content = await generateDailySummary({
      settings,
      conversation,
      summaryDate: summary.summaryDate,
      changeEvents: `Revision reason: ${reason}\n\n${formatEventLog(events) || "No tracked events for this date."}`,
      changedNodes,
      allNodes,
      previousSummaries: previousSummaries.map((item) => `${item.summaryDate}\n${item.content}`).join("\n\n"),
    });
  }

  const revision = await prisma.dailySummaryRevision.create({
    data: {
      dailySummaryId: summaryId,
      content,
      reason,
      revisionNumber: revisionCount + 1,
    },
  });
  await prisma.dailySummary.update({ where: { id: summaryId }, data: { summaryStatus: "revised" } });
  await recordEvent({ conversationId: treeId, eventType: "daily_summary_revised", eventPayload: { summaryId, revisionId: revision.id, reason } });
  await rebuildTreeSearchIndex(treeId);

  return NextResponse.json(revision, { status: 201 });
}
