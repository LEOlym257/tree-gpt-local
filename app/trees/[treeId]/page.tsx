import TreeWorkspace from "./workspace";

export default async function TreePage(context: { params: Promise<{ treeId: string }> }) {
  const { treeId } = await context.params;
  return <TreeWorkspace treeId={treeId} />;
}
