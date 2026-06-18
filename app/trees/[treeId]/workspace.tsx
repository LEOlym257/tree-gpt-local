"use client";

import "@xyflow/react/dist/style.css";
import { Background, Controls, Edge, Handle, MarkerType, MiniMap, Node, Position, ReactFlow, ReactFlowInstance } from "@xyflow/react";
import { ArrowLeft, Copy, Download, FileClock, GitBranch, Loader2, MapPin, MessageSquarePlus, RefreshCcw, Save, Search } from "lucide-react";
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

function parseTerms(value?: string | string[]) {
  if (Array.isArray(value)) return value;
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((item) => typeof item === "string") : [];
  } catch {
    return [];
  }
}

function parseResearchLog(content: string) {
  const headings = [
    "New / Edited Nodes",
    "Core Research Questions",
    "Key Concepts and Technical Points",
    "Understandings / Tentative Conclusions",
    "Open Questions",
    "Next Steps",
    "Referenced Nodes",
  ];
  const pattern = new RegExp(`(?:^|\\n)\\s*(?:\\d+\\.\\s*)?(?:\\*\\*)?(${headings.map((heading) => heading.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})(?:\\*\\*)?\\s*:?`, "g");
  const matches = [...content.matchAll(pattern)];
  if (!matches.length) return [{ title: "Research Log", body: content.trim() }];
  return matches.map((match, index) => {
    const start = (match.index ?? 0) + match[0].length;
    const end = matches[index + 1]?.index ?? content.length;
    return { title: match[1], body: content.slice(start, end).trim() || "No entry." };
  });
}

function layoutNodes(items: ConversationNodeDto[], activePathIds: Set<string>, selectedId: string | null) {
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
    const childCount = children.get(item.id)?.length ?? 0;
    const isActivePath = activePathIds.has(item.id);
    const isDimmed = Boolean(selectedId && activePathIds.size && !isActivePath);
    return {
      id: item.id,
      type: "treeNode",
      position: { x: level * 270, y: index * 126 },
      data: {
        title: item.nodeTitle,
        note: item.briefNote,
        isRoot: !item.parentId,
        isLeaf: childCount === 0,
        isActivePath,
        isDimmed,
        childCount,
        terms: [...parseTerms(item.extractedTerms), ...parseTerms(item.extractedTermsJson)].slice(0, 3),
      },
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
      className: activePathIds.has(item.id) && activePathIds.has(item.parentId!) ? "active-edge" : selectedId ? "dim-edge" : "",
    }));

  return { flowNodes, edges };
}

const TreeFlowNode = memo(function TreeFlowNode({
  data,
  selected,
}: {
  data: { title?: string; note?: string; isRoot?: boolean; isLeaf?: boolean; isActivePath?: boolean; isDimmed?: boolean; childCount?: number; terms?: string[] };
  selected: boolean;
}) {
  return (
    <div className={`flow-node ${selected ? "selected" : ""} ${data.isActivePath ? "active-path" : ""} ${data.isDimmed ? "dimmed" : ""}`} title={data.note || data.title}>
      <Handle type="target" position={Position.Left} />
      <div className="flow-node-title">{data.title || "Untitled node"}</div>
      <div className="flow-node-badges">
        {data.isRoot ? <span>Root</span> : null}
        {data.isLeaf ? <span>Leaf</span> : <span>{data.childCount} branches</span>}
      </div>
      {data.terms?.length ? <div className="flow-node-terms">{data.terms.join(" / ")}</div> : null}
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
  const [revisionNotes, setRevisionNotes] = useState<Record<string, string>>({});
  const [rfInstance, setRfInstance] = useState<ReactFlowInstance | null>(null);
  const [treeForm, setTreeForm] = useState({ name: "", description: "", defaultSystemPrompt: "", defaultProviderConfigId: "", defaultModelName: "" });

  const selectedNode = nodes.find((node) => node.id === selectedId) ?? null;
  const selectedChildren = selectedId ? nodes.filter((node) => node.parentId === selectedId) : [];
  const isLeaf = Boolean(selectedNode && selectedChildren.length === 0);
  const activePathIds = useMemo(() => new Set(path.map((node) => node.id)), [path]);
  const selectedTerms = selectedNode
    ? [...parseTerms(selectedNode.extractedTerms), ...parseTerms(selectedNode.extractedTermsJson), ...parseTerms(selectedNode.summaryTerms), ...parseTerms(selectedNode.summaryTermsJson)].slice(0, 10)
    : [];

  const filteredNodes = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return nodes;
    return nodes.filter((node) => {
      const terms = [...parseTerms(node.extractedTerms), ...parseTerms(node.extractedTermsJson), ...parseTerms(node.summaryTerms), ...parseTerms(node.summaryTermsJson)];
      return [node.nodeTitle, node.briefNote || "", ...terms].some((value) => value.toLowerCase().includes(q));
    });
  }, [nodes, search]);

  const { flowNodes, edges } = useMemo(() => layoutNodes(filteredNodes, activePathIds, selectedId), [filteredNodes, activePathIds, selectedId]);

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

  function centerSelected() {
    if (!selectedId || !rfInstance) return;
    const node = rfInstance.getNode(selectedId);
    if (node) rfInstance.setCenter(node.position.x + 90, node.position.y + 42, { zoom: 1.1, duration: 500 });
  }

  async function copyText(value: string) {
    await navigator.clipboard.writeText(value);
  }

  async function createSummaryRevision(summaryId: string, options: { regenerate?: boolean } = {}) {
    const correctionNote = revisionNotes[summaryId]?.trim() || "";
    if (!correctionNote && !options.regenerate) return;
    setBusy(true);
    await fetch(`/api/trees/${treeId}/daily-summaries/${summaryId}/revisions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        reason: options.regenerate ? "Regenerated from current tree state" : "Manual correction note",
        correctionNote,
        regenerate: Boolean(options.regenerate),
      }),
    });
    setRevisionNotes((current) => ({ ...current, [summaryId]: "" }));
    const response = await fetch(`/api/trees/${treeId}/daily-summaries`);
    setSummaries(await response.json());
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
          <button className="toolbar-button" onClick={centerSelected} disabled={!selectedId}>
            <MapPin size={16} />
            Center selected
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

      <section className="flow-canvas">
        <div className="path-bar">
          <GitBranch size={16} />
          {path.length ? (
            <div className="breadcrumb-row">
              {path.map((node, index) => (
                <button key={node.id} className={`breadcrumb-pill ${node.id === selectedId ? "active" : ""}`} onClick={() => setSelectedId(node.id)} title={node.nodeTitle}>
                  {index + 1}. {node.nodeTitle}
                </button>
              ))}
            </div>
          ) : (
            <span className="muted">No active path yet</span>
          )}
        </div>
        {nodes.length ? (
          <ReactFlow nodes={flowNodes} edges={edges} nodeTypes={nodeTypes} onNodeClick={onNodeClick} onInit={setRfInstance} fitView>
            <Background />
            <Controls />
            <MiniMap pannable zoomable nodeStrokeWidth={3} />
          </ReactFlow>
        ) : (
          <div className="empty-flow">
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
                {selectedTerms.length ? (
                  <div className="term-strip">
                    {selectedTerms.map((term) => (
                      <span className="term-chip" key={term}>
                        {term}
                      </span>
                    ))}
                  </div>
                ) : null}
                <section>
                  <div className="label">User message</div>
                  <div className="message user">
                    <div className="message-actions">
                      <button className="icon-text-button" onClick={() => copyText(selectedNode.userMessage)}>
                        <Copy size={14} />
                        Copy
                      </button>
                    </div>
                    {selectedNode.userMessage}
                  </div>
                </section>
                <section>
                  <div className="label">Assistant response</div>
                  <div className="message">
                    <div className="message-actions">
                      <button className="icon-text-button" onClick={() => copyText(selectedNode.assistantResponse)}>
                        <Copy size={14} />
                        Copy
                      </button>
                    </div>
                    {selectedNode.assistantResponse}
                  </div>
                </section>
                <section className="card" style={{ padding: 12, fontSize: 13, display: "grid", gap: 6 }}>
                  <div>Parent: {selectedNode.parentId || "Root"}</div>
                  <div>Children: {selectedChildren.length || "None"}</div>
                  <div>Updated: {formatDate(selectedNode.updatedAt)}</div>
                  <div>Path depth: {path.length || 1}</div>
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
                  Append-only Research Logs with correction notes and revisions.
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
                <article key={summary.id} className="card research-log-card">
                  <div className="summary-card-head">
                    <div>
                      <h3 style={{ margin: 0 }}>{summary.summaryDate}</h3>
                      <p className="muted" style={{ margin: "3px 0 0" }}>
                        {summary.summaryStatus || "generated"} / {summary.changedNodeIds?.length || 0} changed nodes
                      </p>
                    </div>
                    <div className="button-row">
                      <button className="toolbar-button" onClick={() => copyText(summary.content)}>
                        <Copy size={16} />
                        Copy
                      </button>
                      <button className="toolbar-button" onClick={() => createSummaryRevision(summary.id, { regenerate: true })} disabled={busy}>
                        <RefreshCcw size={16} />
                        Revision
                      </button>
                    </div>
                  </div>
                  <div className="research-log-sections">
                    {parseResearchLog(summary.content).map((section) => (
                      <section className="research-log-section" key={section.title}>
                        <h4>{section.title}</h4>
                        <div>{section.body}</div>
                      </section>
                    ))}
                  </div>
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
                  <div className="revision-box">
                    <textarea
                      className="textarea compact-textarea"
                      value={revisionNotes[summary.id] || ""}
                      onChange={(event) => setRevisionNotes((current) => ({ ...current, [summary.id]: event.target.value }))}
                      placeholder="Add a correction note as a new revision"
                    />
                    <button className="toolbar-button" onClick={() => createSummaryRevision(summary.id)} disabled={busy || !revisionNotes[summary.id]?.trim()}>
                      <FileClock size={16} />
                      Save correction note
                    </button>
                  </div>
                  {summary.revisions?.length ? (
                    <details className="revision-list">
                      <summary>{summary.revisions.length} revision{summary.revisions.length > 1 ? "s" : ""}</summary>
                      {summary.revisions.map((revision) => (
                        <article key={revision.id} className="revision-item">
                          <strong>Revision {revision.revisionNumber}</strong>
                          <span className="muted">{revision.reason || "No reason"} / {formatDate(revision.createdAt)}</span>
                          <div>{revision.content}</div>
                        </article>
                      ))}
                    </details>
                  ) : null}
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
