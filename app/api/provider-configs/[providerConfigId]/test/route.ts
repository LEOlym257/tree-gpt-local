import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { serializeProviderConfig, testProviderConfig } from "@/lib/llm";

export async function POST(_: Request, context: { params: Promise<{ providerConfigId: string }> }) {
  const { providerConfigId } = await context.params;
  const config = await prisma.lLMProviderConfig.findUnique({ where: { id: providerConfigId } });
  if (!config) return NextResponse.json({ error: "Provider config not found" }, { status: 404 });

  await prisma.lLMProviderConfig.update({
    where: { id: providerConfigId },
    data: { lastStatus: "testing", lastTestedAt: new Date(), lastErrorMessage: null },
  });

  const result = await testProviderConfig(config);
  const updated = await prisma.lLMProviderConfig.update({
    where: { id: providerConfigId },
    data: {
      lastStatus: result.status,
      lastErrorMessage: result.error,
      lastTestedAt: new Date(),
    },
  });

  return NextResponse.json(serializeProviderConfig(updated));
}
