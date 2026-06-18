import { NextResponse } from "next/server";
import { detectProviderType } from "@/lib/llm";

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const providerType = detectProviderType({
    providerType: body.providerType,
    apiKey: body.apiKey,
    baseUrl: body.baseUrl,
    extraHeadersJson: body.extraHeadersJson,
  });

  return NextResponse.json({ providerType });
}
