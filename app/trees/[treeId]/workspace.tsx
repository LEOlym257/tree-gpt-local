"use client";

import "@xyflow/react/dist/style.css";
import { Background, Controls, Edge, Handle, MarkerType, Node, Position, ReactFlow } from "@xyflow/react";
import { ArrowLeft, Download, FileClock, Loader2, MessageSquarePlus, RefreshCcw, Save, Search } from "lucide-react";
import Link from "next/link";
import { FormEvent, memo, useCallback, useEffect, useMemo, useState } from "react";
import type { ConversationNodeDto, DailySummaryDto, ProviderConfigDto, TreeSummary } from "@/types/app";

type Tab = "detail" | "chat" | "diary" | "settings";

function formatDate(value?: string | null) {
  if (!value) return "None";
  return new Intl.DateTimeFormat("en", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

function layoutNodes(items: ConversationNodeDto[]) {
  const children = new Map<string | null, ConversationNodeDto[]>();
  for (const item of items) {
    const key = item.parentId ?? null;
    children.set(key, [...(children.get(key) ?? []), item]);
  }

  for (const list of children.values()) {
    list.sort((a, b) => a.orderIndex - b.orderIndex || new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  }

  const levels = new Map<string, number>();
  const visit = (node: ConversationNodeDto, depth: number) => {
    levels.set(node.id, depth);
    for (const child of children.get(node.id) ?? []) visit(child, depth + 1);
  };
  for (const root of children.get(null) ?? []) visit(root, 0);

  const perLevel = new Map<number, ConversationNodeDto[]>();
  for (const node of items) {
    const level = levels.get(node.id) ?? 0;
    perLevel.set(level, [...(perLevel.get(level) ?? []), node]);
  }

  const flowNodes: Node[] = items.map((item) => {
    const level = levels.get(item.id) ?? 0;
    const index = (perLevel.get(level) ?? []).findIndex((node) => node.id === item.id);
    return {
      id: item.id,
      type: "treeNode",
      position: { x: level * 250, y: index * 118 },
      data: { title: item.nodeTitle, note: item.briefNote },
    };
  });

  const edges: Edge[] = items
    .filter((item) => item.parentId)
    .map((item) => ({
      id: `${item.parentId}-${item.id}`,
      source: item.parentId!,
      target: item.id,
      type: "smoothstep",
      markerEnd: { type: MarkerType.ArrowClosed },
    }));

  return { flowNodes, edges };
}

const TreeFlowNode = memo(function TreeFlowNode({ data, selected }: { data: { title?: string; note?: string }; selected: boolean }) {
  return (
    <div className={`flow-node ${selected ? "selected" : ""}`} title={data.note || data.title}>
      <Handle type="target" position={Position.Left} />
      <div>{data.title || "Untitled node"}</div>
      <Handle type="source" position={Position.Right} />
    </div>
  );
});

const nodeTypes = { treeNode: TreeFlowNode };

export default function TreeWorkspace({ treeId }: { treeId: string }) {
  const [tree, setTree] = useState<(TreeSummary & { nodes: ConversationNodeDto[]; dailySummaries: DailySummaryDto[] }) | null>(null);
  const [providers, setProviders] = useState<ProviderConfigDto[]>([]);
  const [nodes, setNodes] = useState<ConversationNodeDto[]>([]);
  const [summaries, setSummaries] = useState<DailySummaryDto[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [path, setPath] = useState<ConversationNodeDto[]>([]);
  const [tab, setTab] = useState<Tab>("chat");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState("");
  const [summaryDate, setSummaryDate] = useState(new Date().toISOString().slice(0, 10));
  const [treeForm, setTreeForm] = useState({ name: "", description: "", defaultSystemPrompt: "", defaultProviderConfigId: "", defaultModelName: "" });

  const selectedNode = nodes.find((node) => node.id === selectedId) ?? null;
  const selectedChildren = selectedId ? nodes.filter((node) => node.parentId === selectedId) : [];
  const isLeaf = Boolean(selectedNode && selectedChildren.length === 0);

  const filteredNodes = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return nodes;
    return nodes.filter((node) =>
      [node.nodeTitle, node.userMessage, node.assistantResponse, node.briefNote || ""].some((value) => value.toLowerCase().includes(q)),
    );
  }, [nodes, search]);

  const { flowNodes, edges } = useMemo(() => layoutNodes(filteredNodes), [filteredNodes]);

  async function load() {
    const [response, providerResponse] = await Promise.all([fetch(`/api/trees/${treeId}`), fetch("/api/provider-configs")]);
    const data = await response.json();
    setProviders(await providerResponse.json());
    setTree(data);
    setNodes(data.nodes || []);
    setSummaries(data.dailySummaries || []);
    setTreeForm({
      name: data.name || "",
      description: data.description || "",
      defaultSystemPrompt: data.defaultSystemPrompt || "",
      defaultProviderConfigId: data.defaultProviderConfigId || "",
      defaultModelName: data.defaultModelName || "",
    });
    if (!selectedId && data.nodes?.length) {
      const lastNode = data.nodes.find((node: ConversationNodeDto) => node.id === data.lastNodeId) || data.nodes[data.nodes.length - 1];
      setSelectedId(lastNode.id);
    }
  }

  const loadPath = useCallback(async () => {
    if (!selectedId) {
      setPath([]);
      return;
    }
    const response = await fetch(`/api/nodes/${selectedId}/path`);
    setPath(await response.json());
  }, [selectedId]);

  useEffect(() => {
    load();
  }, [treeId]);

  useEffect(() => {
    loadPath();
  }, [loadPath]);

  async function sendMessage(event: FormEvent) {
    event.preventDefault();
    if (!message.trim()) return;
    setBusy(true);
    const response = await fetch(`/api/trees/${treeId}/nodes`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userMessage: message, parentId: selectedId }),
    });
    const node = await response.json();
    setMessage("");
    setSelectedId(node.id);
    await load();
    setBusy(false);
  }

  async function saveTree(event: FormEvent) {
    event.preventDefault();
    await fetch(`/api/trees/${treeId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(treeForm),
    });
    await load();
  }

  async function generateSummary() {
    setBusy(true);
    const response = await fetch(`/api/trees/${treeId}/daily-summaries/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ summaryDate }),
    });
    const summary = await response.json();
    setSummaries((current) => [summary, ...current]);
    setTab("diary");
    setBusy(false);
  }

  async function summarizePath() {
    if (!selectedId) return;
    setBusy(true);
    await fetch("/api/path-summary", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ leafNodeId: selectedId }),
    });
    setBusy(false);
  }

  async function regenerateTitle() {
    if (!selectedId) return;
    setBusy(true);
    await fetch(`/api/nodes/${selectedId}/regenerate-title`, { method: "POST" });
    await load();
    setBusy(false);
  }

  const onNodeClick = useCallback((_: unknown, node: Node) => {
    setSelectedId(node.id);
    setTab("detail");
  }, []);

  if (!tree) {
    return (
      <main className="page-shell">
        <Loader2 />
      </main>
    );
  }

  return (
    <main className="detail-layout">
      <aside className="panel" style={{ padding: 16, display: "grid", alignContent: "start", gap: 16 }}>
        <Link className="ghost-button" href="/" style={{ justifyContent: "flex-start" }}>
          <ArrowLeft size={16} />
          Directory
        </Link>
        <div>
          <h1 style={{ margin: "0 0 6px", fontSize: 22 }}>{tree.name}</h1>
          <p className="muted" style={{ margin: 0, lineHeight: 1.45 }}>
            {tree.description || "No description yet."}
          </p>
        </div>
        <div className="card" style={{ padding: 12, display: "grid", gap: 8, fontSize: 13 }}>
          <div>
            <strong>{nodes.length}</strong> nodes
          </div>
          <div>Updated {formatDate(tree.updatedAt)}</div>
          <div>Selected {selectedNode?.nodeTitle || "None"}</div>
          <div>{selectedNode ? (isLeaf ? "Leaf node" : "Branch point") : "Empty tree"}</div>
        </div>
        <label>
          <span className="label">Node search</span>
          <div style={{ position: "relative" }}>
            <Search size={16} style={{ position: "absolute", left: 10, top: 11, color: "#697180" }} />
            <input className="input" style={{ paddingLeft: 34 }} value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search current tree" />
          </div>
        </label>
        <div style={{ display: "grid", gap: 8 }}>
          <button className="toolbar-button" onClick={() => setTab("diary")}>
            <FileClock size={16} />
            Daily Summary
          </button>
          <button className="toolbar-button" onClick={summarizePath} disabled={!selectedId || busy}>
            <RefreshCcw size={16} />
            Summarize path
          </button>
          <button className="toolbar-button" onClick={regenerateTitle} disabled={!selectedId || busy}>
            <RefreshCcw size={16} />
            Regenerate title
          </button>
          <a className="toolbar-button" href={`/api/export/tree/${treeId}`} target="_blank">
            <Download size={16} />
            Export JSON
          </a>
        </div>
      </aside>

      <section style={{ minHeight: 620, position: "relative" }}>
        {nodes.length ? (
          <ReactFlow nodes={flowNodes} edges={edges} nodeTypes={nodeTypes} onNodeClick={onNodeClick} fitView>
            <Background />
            <Controls />
          </ReactFlow>
        ) : (
          <div style={{ padding: 28 }}>
            <h2 style={{ marginTop: 0 }}>Start the root node</h2>
            <p className="muted">Send the first message from the chat tab to create this tree's root node.</p>
          </div>
        )}
      </section>

      <aside className="right-panel">
        <div className="tabs">
          {(["detail", "chat", "diary", "settings"] as Tab[]).map((item) => (
            <button key={item} className={`tab ${tab === item ? "active" : ""}`} onClick={() => setTab(item)}>
              {item[0].toUpperCase() + item.slice(1)}
            </button>
          ))}
        </div>

        <div style={{ padding: 16, display: "grid", gap: 14 }}>
          {tab === "detail" && (
            selectedNode ? (
              <>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 10 }}>
                  <div>
                    <h2 style={{ margin: "0 0 4px" }}>{selectedNode.nodeTitle}</h2>
                    <p className="muted" style={{ margin: 0 }}>
                      Created {formatDate(selectedNode.createdAt)}
                    </p>
                  </div>
                  <button className="toolbar-button" onClick={() => setTab("chat")}>
                    <MessageSquarePlus size={16} />
                    Continue
                  </button>
                </div>
                <section>
                  <div className="label">User message</div>
                  <div className="message user">{selectedNode.userMessage}</div>
                </section>
                <section>
                  <div className="label">Assistant response</div>
                  <div className="message">{selectedNode.assistantResponse}</div>
                </section>
                <section className="card" style={{ padding: 12, fontSize: 13, display: "grid", gap: 6 }}>
                  <div>Parent: {selectedNode.parentId || "Root"}</div>
                  <div>Children: {selectedChildren.length || "None"}</div>
                  <div>Updated: {formatDate(selectedNode.updatedAt)}</div>
                </section>
              </>
            ) : (
              <p className="muted">No node selected.</p>
            )
          )}

          {tab === "chat" && (
            <>
              <div>
                <h2 style={{ margin: "0 0 4px" }}>Linear Chat</h2>
                <p className="muted" style={{ margin: 0 }}>
                  {selectedNode ? `Context uses the path to "${selectedNode.nodeTitle}".` : "This message will create the root node."}
                </p>
              </div>
              <div style={{ display: "grid", gap: 10 }}>
                {path.map((node) => (
                  <div key={node.id} style={{ display: "grid", gap: 8 }}>
                    <div className="message user">
                      <strong>User</strong>
                      <br />
                      {node.userMessage}
                    </div>
                    <div className="message">
                      <strong>Assistant</strong>
                      <br />
                      {node.assistantResponse}
                    </div>
                  </div>
                ))}
              </div>
              <form onSubmit={sendMessage} style={{ display: "grid", gap: 10 }}>
                <textarea className="textarea" value={message} onChange={(event) => setMessage(event.target.value)} placeholder={selectedNode ? "Continue from the selected node" : "Create the root node"} />
                <button className="primary-button" disabled={busy || !message.trim()}>
                  {busy ? <Loader2 size={16} /> : <MessageSquarePlus size={16} />}
                  Send and create node
                </button>
              </form>
            </>
          )}

          {tab === "diary" && (
            <>
              <div>
                <h2 style={{ margin: "0 0 4px" }}>Daily Summary</h2>
                <p className="muted" style={{ margin: 0 }}>
                  Append-only summaries generated manually for now.
                </p>
              </div>
              <div className="card" style={{ padding: 12, display: "grid", gap: 10 }}>
                <label>
                  <span className="label">Summary date</span>
                  <input className="input" type="date" value={summaryDate} onChange={(event) => setSummaryDate(event.target.value)} />
                </label>
                <button className="toolbar-button" onClick={generateSummary} disabled={busy}>
                  <FileClock size={16} />
                  Generate Daily Summary
                </button>
              </div>
              {summaries.map((summary) => (
                <article key={summary.id} className="card" style={{ padding: 14, display: "grid", gap: 10 }}>
                  <h3 style={{ margin: 0 }}>{summary.summaryDate}</h3>
                  <div className="message">{summary.content}</div>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    {(summary.changedNodeIds || []).map((id) => {
                      const node = nodes.find((item) => item.id === id);
                      return (
                        <button key={id} className="toolbar-button" onClick={() => node && setSelectedId(node.id)}>
                          {node?.nodeTitle || id}
                        </button>
                      );
                    })}
                  </div>
                </article>
              ))}
            </>
          )}

          {tab === "settings" && (
            <form onSubmit={saveTree} style={{ display: "grid", gap: 12 }}>
              <h2 style={{ margin: 0 }}>Tree Settings</h2>
              <label>
                <span className="label">Name</span>
                <input className="input" value={treeForm.name} onChange={(event) => setTreeForm({ ...treeForm, name: event.target.value })} />
              </label>
              <label>
                <span className="label">Description</span>
                <textarea className="textarea" value={treeForm.description} onChange={(event) => setTreeForm({ ...treeForm, description: event.target.value })} />
              </label>
              <label>
                <span className="label">Tree system prompt</span>
                <textarea className="textarea" value={treeForm.defaultSystemPrompt} onChange={(event) => setTreeForm({ ...treeForm, defaultSystemPrompt: event.target.value })} />
              </label>
              <label>
                <span className="label">Tree Provider</span>
                <select className="select" value={treeForm.defaultProviderConfigId} onChange={(event) => setTreeForm({ ...treeForm, defaultProviderConfigId: event.target.value })}>
                  <option value="">Use global default provider</option>
                  {providers.map((provider) => (
                    <option key={provider.id} value={provider.id}>
                      {provider.displayName} · {provider.modelName}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span className="label">Model override</span>
                <input className="input" value={treeForm.defaultModelName} onChange={(event) => setTreeForm({ ...treeForm, defaultModelName: event.target.value })} placeholder="Use provider model" />
              </label>
              <button className="primary-button">
                <Save size={16} />
                Save tree settings
              </button>
            </form>
          )}
        </div>
      </aside>
    </main>
  );
}
