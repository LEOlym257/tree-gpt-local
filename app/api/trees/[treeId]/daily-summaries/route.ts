import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

function parseList(value: string | null | undefined) {
  if (!value) return [];
  try {
    return JSON.parse(value);
  } catch {
    return [];
  }
}

export async function GET(_: Request, context: { params: Promise<{ treeId: string }> }) {
  const { treeId } = await context.params;
  const summaries = await prisma.dailySummary.findMany({
    where: { conversationId: treeId },
    orderBy: { summaryDate: "desc" },
    include: { revisions: { orderBy: { revisionNumber: "desc" } } },
  });
  return NextResponse.json(
    summaries.map((summary) => ({
      ...summary,
      referencedNodeIds: parseList(summary.referencedNodeIds),
      changedNodeIds: parseList(summary.changedNodeIds),
    })),
  );
}
