import { NextResponse } from "next/server";
import { getPathToNode } from "@/lib/tree";

export async function GET(_: Request, context: { params: Promise<{ nodeId: string }> }) {
  const { nodeId } = await context.params;
  return NextResponse.json(await getPathToNode(nodeId));
}
