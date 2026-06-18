import { NextResponse } from "next/server";
import { rebuildTreeSearchIndex } from "@/lib/search-index";

export async function POST(_: Request, context: { params: Promise<{ conversationId: string }> }) {
  const { conversationId } = await context.params;
  const index = await rebuildTreeSearchIndex(conversationId);
  if (!index) return NextResponse.json({ error: "Tree not found" }, { status: 404 });
  return NextResponse.json({ rebuilt: conversationId, updatedAt: index.updatedAt });
}
