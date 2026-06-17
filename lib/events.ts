import { prisma } from "@/lib/db";

export async function recordEvent(input: {
  conversationId: string;
  nodeId?: string | null;
  eventType: string;
  eventPayload?: unknown;
}) {
  return prisma.conversationChangeEvent.create({
    data: {
      conversationId: input.conversationId,
      nodeId: input.nodeId ?? null,
      eventType: input.eventType,
      eventPayload: input.eventPayload === undefined ? null : JSON.stringify(input.eventPayload),
    },
  });
}
