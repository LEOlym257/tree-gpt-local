import { NextResponse } from "next/server";
import { searchTrees } from "@/lib/search-index";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const q = searchParams.get("q")?.trim();
  if (!q) return NextResponse.json({ trees: [], nodes: [], summaries: [] });
  return NextResponse.json({ trees: await searchTrees(q), nodes: [], summaries: [] });
}
