import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const q = searchParams.get("q")?.trim();
  const trees = await prisma.conversation.findMany({
    where: {
      archivedAt: null,
      ...(q
        ? {
            OR: [
              { name: { contains: q } },
              { description: { contains: q } },
              { nodes: { some: { OR: [{ nodeTitle: { contains: q } }, { userMessage: { contains: q } }, { assistantResponse: { contains: q } }] } } },
              { dailySummaries: { some: { content: { contains: q } } } },
            ],
          }
        : {}),
    },
    orderBy: { updatedAt: "desc" },
    include: {
      nodes: { select: { id: true }, where: { isArchived: false } },
      dailySummaries: { select: { summaryDate: true, generatedAt: true }, orderBy: { generatedAt: "desc" }, take: 1 },
    },
  });

  return NextResponse.json(
    trees.map((tree) => ({
      ...tree,
      nodes: undefined,
      nodeCount: tree.nodes.length || tree.nodeCount,
      lastDailySummary: tree.dailySummaries[0] ?? null,
      dailySummaries: undefined,
    })),
  );
}

export async function POST(request: Request) {
  const body = await request.json();
  const tree = await prisma.conversation.create({
    data: {
      name: body.name || "Untitled Tree",
      description: body.description || null,
      defaultSystemPrompt: body.defaultSystemPrompt || null,
      defaultLanguage: body.defaultLanguage || "English",
    },
  });

  return NextResponse.json(tree, { status: 201 });
}
