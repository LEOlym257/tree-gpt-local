import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getUserSettings } from "@/lib/settings";

export async function GET() {
  return NextResponse.json(await getUserSettings());
}

export async function PATCH(request: Request) {
  const body = await request.json();
  const settings = await getUserSettings();
  const updated = await prisma.userSettings.update({
    where: { id: settings.id },
    data: {
      defaultSystemPrompt: body.defaultSystemPrompt,
      defaultLanguage: body.defaultLanguage,
      defaultModel: body.defaultModel,
      timezone: body.timezone,
      summaryGenerationTime: body.summaryGenerationTime,
      openaiApiKey: body.openaiApiKey,
    },
  });

  return NextResponse.json(updated);
}
