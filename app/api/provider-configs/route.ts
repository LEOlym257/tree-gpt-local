import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { detectProviderType, serializeProviderConfig, setDefaultProviderConfig, testProviderConfig, writeStoredApiKey } from "@/lib/llm";

export async function GET() {
  const configs = await prisma.lLMProviderConfig.findMany({
    orderBy: [{ isDefault: "desc" }, { updatedAt: "desc" }],
  });
  return NextResponse.json(configs.map(serializeProviderConfig));
}

export async function POST(request: Request) {
  const body = await request.json();
  const providerType = detectProviderType({
    providerType: body.providerType,
    apiKey: body.apiKey,
    baseUrl: body.baseUrl,
    extraHeadersJson: body.extraHeadersJson,
  });
  const shouldBeDefault = Boolean(body.isDefault);

  const config = await prisma.lLMProviderConfig.create({
    data: {
      providerType,
      displayName: String(body.displayName || "New Provider").trim(),
      apiKeyEncryptedOrLocal: await writeStoredApiKey(body.apiKey),
      baseUrl: body.baseUrl?.trim() || null,
      modelName: String(body.modelName || "gpt-4.1-mini").trim(),
      defaultTemperature: body.defaultTemperature === "" || body.defaultTemperature === undefined ? 0.7 : Number(body.defaultTemperature),
      supportsStreaming: Boolean(body.supportsStreaming),
      extraHeadersJson: body.extraHeadersJson || "{}",
      isDefault: shouldBeDefault,
      lastStatus: "ready_to_test",
    },
  });

  if (shouldBeDefault) await setDefaultProviderConfig(config.id);
  return NextResponse.json(serializeProviderConfig(config), { status: 201 });
}
