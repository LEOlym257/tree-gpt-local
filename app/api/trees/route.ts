import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { serializeProviderConfig } from "@/lib/llm";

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
              { title: { contains: q } },
              { description: { contains: q } },
              { nodes: { some: { nodeTitle: { contains: q } } } },
            ],
          }
        : {}),
    },
    orderBy: { updatedAt: "desc" },
    include: {
      defaultProviderConfig: true,
      nodes: { select: { id: true, nodeTitle: true, createdAt: true }, where: { isArchived: false }, orderBy: { createdAt: "desc" } },
      dailySummaries: { select: { summaryDate: true, generatedAt: true }, orderBy: { generatedAt: "desc" }, take: 1 },
    },
  });

  return NextResponse.json(
    trees.map((tree) => ({
      ...tree,
      nodes: undefined,
      defaultProviderConfig: tree.defaultProviderConfig ? serializeProviderConfig(tree.defaultProviderConfig) : null,
      nodeCount: tree.nodes.length || tree.nodeCount,
      latestNodeTitle: tree.nodes[0]?.nodeTitle ?? null,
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
