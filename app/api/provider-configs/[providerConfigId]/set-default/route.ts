import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { serializeProviderConfig, setDefaultProviderConfig } from "@/lib/llm";

export async function POST(_: Request, context: { params: Promise<{ providerConfigId: string }> }) {
  const { providerConfigId } = await context.params;
  const existing = await prisma.lLMProviderConfig.findUnique({ where: { id: providerConfigId } });
  if (!existing) return NextResponse.json({ error: "Provider config not found" }, { status: 404 });

  await setDefaultProviderConfig(providerConfigId);
  const updated = await prisma.lLMProviderConfig.findUnique({ where: { id: providerConfigId } });

  return NextResponse.json(serializeProviderConfig(updated!));
}
