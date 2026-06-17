import type { ConversationNode } from "@prisma/client";
import { prisma } from "@/lib/db";

export type NodeWithChildren = ConversationNode & { children: NodeWithChildren[] };

export function buildNodeTree(nodes: ConversationNode[]) {
  const byId = new Map<string, NodeWithChildren>();
  const roots: NodeWithChildren[] = [];

  for (const node of nodes) {
    byId.set(node.id, { ...node, children: [] });
  }

  for (const node of byId.values()) {
    if (node.parentId && byId.has(node.parentId)) {
      byId.get(node.parentId)!.children.push(node);
    } else {
      roots.push(node);
    }
  }

  const sortNodes = (items: NodeWithChildren[]) => {
    items.sort((a, b) => a.orderIndex - b.orderIndex || a.createdAt.getTime() - b.createdAt.getTime());
    items.forEach((item) => sortNodes(item.children));
  };
  sortNodes(roots);

  return roots;
}

export async function getPathToNode(nodeId: string) {
  const path: ConversationNode[] = [];
  let current = await prisma.conversationNode.findUnique({ where: { id: nodeId } });

  while (current) {
    path.unshift(current);
    current = current.parentId
      ? await prisma.conversationNode.findUnique({ where: { id: current.parentId } })
      : null;
  }

  return path;
}

export function pathToMessages(path: ConversationNode[]) {
  return path.flatMap((node) => [
    { role: "user" as const, content: node.userMessage },
    { role: "assistant" as const, content: node.assistantResponse },
  ]);
}
