import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const q = searchParams.get("q")?.trim();
  if (!q) return NextResponse.json({ trees: [], nodes: [], summaries: [] });

  const [trees, nodes, summaries] = await Promise.all([
    prisma.conversation.findMany({
      where: { archivedAt: null, OR: [{ name: { contains: q } }, { description: { contains: q } }] },
      take: 20,
    }),
    prisma.conversationNode.findMany({
      where: {
        isArchived: false,
        OR: [{ nodeTitle: { contains: q } }, { userMessage: { contains: q } }, { assistantResponse: { contains: q } }],
      },
      take: 30,
    }),
    prisma.dailySummary.findMany({
      where: { content: { contains: q } },
      take: 20,
    }),
  ]);

  return NextResponse.json({ trees, nodes, summaries });
}
