import { NextResponse } from "next/server";
import { rebuildAllTreeSearchIndexes } from "@/lib/search-index";

export async function POST() {
  const rebuilt = await rebuildAllTreeSearchIndexes();
  return NextResponse.json({ rebuilt: rebuilt.length });
}
