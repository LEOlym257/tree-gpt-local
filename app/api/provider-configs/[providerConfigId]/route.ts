import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { detectProviderType, serializeProviderConfig, setDefaultProviderConfig, writeStoredApiKey } from "@/lib/llm";

export async function GET(_: Request, context: { params: Promise<{ providerConfigId: string }> }) {
  const { providerConfigId } = await context.params;
  const config = await prisma.lLMProviderConfig.findUnique({ where: { id: providerConfigId } });
  if (!config) return NextResponse.json({ error: "Provider config not found" }, { status: 404 });
  return NextResponse.json(serializeProviderConfig(config));
}

export async function PATCH(request: Request, context: { params: Promise<{ providerConfigId: string }> }) {
  const { providerConfigId } = await context.params;
  const body = await request.json();
  const existing = await prisma.lLMProviderConfig.findUnique({ where: { id: providerConfigId } });
  if (!existing) return NextResponse.json({ error: "Provider config not found" }, { status: 404 });

  const providerType = detectProviderType({
    providerType: body.providerType ?? existing.providerType,
    apiKey: body.apiKey ?? existing.apiKeyEncryptedOrLocal,
    baseUrl: body.baseUrl ?? existing.baseUrl,
    extraHeadersJson: body.extraHeadersJson ?? existing.extraHeadersJson,
  });

  const config = await prisma.lLMProviderConfig.update({
    where: { id: providerConfigId },
    data: {
      providerType,
      displayName: body.displayName === undefined ? undefined : String(body.displayName || "New Provider").trim(),
      apiKeyEncryptedOrLocal: body.apiKey === undefined ? undefined : await writeStoredApiKey(body.apiKey),
      baseUrl: body.baseUrl === undefined ? undefined : body.baseUrl?.trim() || null,
      modelName: body.modelName === undefined ? undefined : String(body.modelName || "gpt-4.1-mini").trim(),
      defaultTemperature: body.defaultTemperature === undefined || body.defaultTemperature === "" ? undefined : Number(body.defaultTemperature),
      supportsStreaming: body.supportsStreaming === undefined ? undefined : Boolean(body.supportsStreaming),
      extraHeadersJson: body.extraHeadersJson === undefined ? undefined : body.extraHeadersJson || "{}",
      isDefault: body.isDefault === undefined ? undefined : Boolean(body.isDefault),
      lastStatus: "ready_to_test",
      lastErrorMessage: null,
    },
  });

  if (body.isDefault) await setDefaultProviderConfig(config.id);
  return NextResponse.json(serializeProviderConfig(config));
}

export async function DELETE(_: Request, context: { params: Promise<{ providerConfigId: string }> }) {
  const { providerConfigId } = await context.params;
  const config = await prisma.lLMProviderConfig.findUnique({ where: { id: providerConfigId } });
  if (!config) return NextResponse.json({ error: "Provider config not found" }, { status: 404 });

  await prisma.conversation.updateMany({
    where: { defaultProviderConfigId: providerConfigId },
    data: { defaultProviderConfigId: null },
  });
  await prisma.lLMProviderConfig.delete({ where: { id: providerConfigId } });

  return NextResponse.json({ ok: true });
}
