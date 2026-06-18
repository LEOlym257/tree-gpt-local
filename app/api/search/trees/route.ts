import { NextResponse } from "next/server";
import { searchTrees } from "@/lib/search-index";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const q = searchParams.get("q")?.trim() || "";
  return NextResponse.json(await searchTrees(q));
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  return NextResponse.json(await searchTrees(String(body.q || body.query || "")));
}
