import { NextResponse } from "next/server";
import { getUserSettings } from "@/lib/settings";
import { generateChatResponse } from "@/lib/llm";
import { searchTrees } from "@/lib/search-index";

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const query = String(body.q || body.query || "").trim();
  const candidates = await searchTrees(query);
  if (!query || candidates.length <= 1) return NextResponse.json(candidates);

  const settings = await getUserSettings();
  const candidateText = candidates
    .slice(0, 12)
    .map((tree, index) =>
      [
        `${index + 1}. id=${tree.id}`,
        `name=${tree.name}`,
        `description=${tree.description || ""}`,
        `matchedNodeTitles=${(tree.matchedNodeTitles || []).join(" | ")}`,
        `matchedTerms=${(tree.matchedTerms || []).join(" | ")}`,
        `topConceptTerms=${(tree.topConceptTerms || []).join(" | ")}`,
      ].join("\n"),
    )
    .join("\n\n");

  const response = await generateChatResponse({
    settings,
    taskType: "search",
    temperature: 0,
    messages: [
      {
        role: "user",
        content: `Rerank these conversation-tree search candidates for the query.
Use only the metadata below. Do not infer from hidden raw messages.
Return only a JSON array of ids in best-to-worst order.

Query: ${query}

Candidates:
${candidateText}`,
      },
    ],
  });

  if (response.status === "mock_mode") return NextResponse.json(candidates);

  try {
    const ids = JSON.parse(response.text) as string[];
    const rank = new Map(ids.map((id, index) => [id, index]));
    return NextResponse.json([...candidates].sort((a, b) => (rank.get(a.id) ?? 999) - (rank.get(b.id) ?? 999)));
  } catch {
    return NextResponse.json(candidates);
  }
}
