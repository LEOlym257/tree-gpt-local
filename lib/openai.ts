import type { ConversationNode, UserSettings } from "@prisma/client";

type Message = {
  role: "system" | "user" | "assistant";
  content: string;
};

function compactOutput(data: unknown): string {
  const value = data as { output_text?: string; output?: Array<{ content?: Array<{ text?: string }> }> };
  if (typeof value.output_text === "string") return value.output_text.trim();
  const chunks = value.output
    ?.flatMap((item) => item.content ?? [])
    .map((content) => content.text)
    .filter(Boolean);
  return chunks?.join("\n").trim() || "";
}

function mockAnswer(userMessage: string) {
  return [
    "Mock response because no OpenAI API key is configured.",
    "",
    `I received: ${userMessage}`,
    "",
    "Paste an API key on the directory page to enable live model responses.",
  ].join("\n");
}

function localTitle(userMessage: string) {
  const cleaned = userMessage
    .replace(/[?.!,;:，。！？；：]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const words = cleaned.split(" ").filter(Boolean);
  return (words.slice(0, 6).join(" ") || "Untitled node").slice(0, 80);
}

export async function callModel(messages: Message[], settings: UserSettings, overrideSystem?: string | null) {
  const apiKey = settings.openaiApiKey || process.env.OPENAI_API_KEY;
  const model = settings.defaultModel || process.env.OPENAI_MODEL || "gpt-4.1-mini";
  const input = overrideSystem
    ? [{ role: "system" as const, content: overrideSystem }, ...messages.filter((message) => message.role !== "system")]
    : messages;

  if (!apiKey) {
    const lastUser = [...messages].reverse().find((message) => message.role === "user")?.content || "";
    return mockAnswer(lastUser);
  }

  const response = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      input,
    }),
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`OpenAI request failed (${response.status}): ${body}`);
  }

  return compactOutput(await response.json());
}

export async function generateAssistantResponse(input: {
  settings: UserSettings;
  systemPrompt: string;
  pathSummary?: string | null;
  recentMessages: Message[];
  userMessage: string;
}) {
  const messages: Message[] = [
    {
      role: "system",
      content: input.systemPrompt,
    },
  ];

  if (input.pathSummary) {
    messages.push({
      role: "user",
      content: `Current Path Memory:\n${input.pathSummary}`,
    });
  }

  messages.push(...input.recentMessages.slice(-10));
  messages.push({ role: "user", content: input.userMessage });

  return callModel(messages, input.settings);
}

export async function generateNodeTitle(settings: UserSettings, userMessage: string, assistantResponse: string) {
  if (!settings.openaiApiKey && !process.env.OPENAI_API_KEY) {
    return localTitle(userMessage);
  }

  const content = await callModel(
    [
      {
        role: "user",
        content: `Create a concise noun phrase title for this dialogue turn.
Rules:
- Return only one title.
- Do not return a full sentence.
- Prefer technical terms.
- Use the same language as the user question.
- Maximum 8 words.
- Do not explain.

User question:
${userMessage}

AI answer:
${assistantResponse}`,
      },
    ],
    settings,
  );

  return (content || userMessage).split("\n")[0].replace(/^["']|["']$/g, "").slice(0, 80);
}

export async function generatePathSummary(settings: UserSettings, path: ConversationNode[]) {
  const linear = path
    .map((node, index) => `Turn ${index + 1}\nUser: ${node.userMessage}\nAssistant: ${node.assistantResponse}`)
    .join("\n\n");

  return callModel(
    [
      {
        role: "user",
        content: `Summarize the following root-to-current-node dialogue path.
Rules:
- This summary will be used as path memory for later model calls.
- Summarize only this path, not sibling branches.
- Preserve the user's goal, key concepts, important conclusions, unresolved questions, and constraints.
- Be compact but useful.
- Use the same language as the conversation.

Current path dialogue:
${linear}`,
      },
    ],
    settings,
  );
}

export async function generateDailySummary(input: {
  settings: UserSettings;
  summaryDate: string;
  changeEvents: string;
  changedNodes: ConversationNode[];
  allNodes: ConversationNode[];
  previousSummaries?: string;
}) {
  const changed = input.changedNodes
    .map((node) => `${node.id}: ${node.nodeTitle}\nUser: ${node.userMessage}\nAssistant: ${node.assistantResponse}`)
    .join("\n\n");
  const allNodes = input.allNodes.map((node) => `${node.id}: ${node.nodeTitle} parent=${node.parentId || "root"}`).join("\n");

  return callModel(
    [
      {
        role: "user",
        content: `Create a daily research diary for this conversation tree.
Rules:
- Do not overwrite previous summaries.
- Only summarize changes from the target date.
- Include new nodes, edited nodes, new branches, important questions and answers, key concepts, current whole-tree state, referenced nodes, changed nodes, unresolved questions, and useful next topics.
- Use clear structure.
- Use the same language as the conversation when possible.

Target date:
${input.summaryDate}

Change events:
${input.changeEvents}

Changed nodes:
${changed || "None"}

Current complete node list:
${allNodes || "None"}

Previous daily summaries, optional:
${input.previousSummaries || "None"}`,
      },
    ],
    input.settings,
  );
}
