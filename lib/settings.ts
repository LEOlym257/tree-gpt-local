import { prisma } from "@/lib/db";

const defaultCommands = [
  "/summarize-path",
  "/daily-summary",
  "/rename-node",
  "/regenerate-title",
  "/continue-from-node",
  "/expand-path",
  "/show-tree",
  "/show-diary",
  "/export",
  "/search",
];

export async function getUserSettings() {
  const existing = await prisma.userSettings.findFirst();
  if (existing) return existing;

  return prisma.userSettings.create({
    data: {
      defaultLanguage: "English",
      defaultModel: process.env.OPENAI_MODEL || "gpt-4.1-mini",
      timezone: "Asia/Hong_Kong",
      summaryGenerationTime: "05:00",
      defaultCommands: JSON.stringify(defaultCommands),
      defaultSystemPrompt:
        "You are a precise, helpful research assistant. Preserve important context and answer in the user's language unless instructed otherwise.",
    },
  });
}
