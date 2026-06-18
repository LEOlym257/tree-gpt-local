import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { listTreeSummaries, rebuildTreeSearchIndex, searchTrees } from "@/lib/search-index";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const q = searchParams.get("q")?.trim();
  return NextResponse.json(q ? await searchTrees(q) : await listTreeSummaries());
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

  await rebuildTreeSearchIndex(tree.id);

  return NextResponse.json(tree, { status: 201 });
}
