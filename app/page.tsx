"use client";

import { Archive, KeyRound, Loader2, Plus, Search, Settings } from "lucide-react";
import Link from "next/link";
import { FormEvent, useEffect, useMemo, useState } from "react";
import type { SettingsDto, TreeSummary } from "@/types/app";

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

export default function DirectoryPage() {
  const [trees, setTrees] = useState<TreeSummary[]>([]);
  const [settings, setSettings] = useState<SettingsDto | null>(null);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ name: "", description: "", defaultSystemPrompt: "" });
  const [apiForm, setApiForm] = useState({ openaiApiKey: "", defaultModel: "", defaultSystemPrompt: "" });

  async function load() {
    setLoading(true);
    const [treeResponse, settingsResponse] = await Promise.all([fetch(`/api/trees?q=${encodeURIComponent(query)}`), fetch("/api/settings")]);
    setTrees(await treeResponse.json());
    const nextSettings = await settingsResponse.json();
    setSettings(nextSettings);
    setApiForm({
      openaiApiKey: nextSettings.openaiApiKey || "",
      defaultModel: nextSettings.defaultModel || "gpt-4.1-mini",
      defaultSystemPrompt: nextSettings.defaultSystemPrompt || "",
    });
    setLoading(false);
  }

  useEffect(() => {
    const handle = setTimeout(load, 180);
    return () => clearTimeout(handle);
  }, [query]);

  async function createTree(event: FormEvent) {
    event.preventDefault();
    if (!form.name.trim()) return;
    setCreating(true);
    const response = await fetch("/api/trees", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form),
    });
    const tree = await response.json();
    window.location.href = `/trees/${tree.id}`;
  }

  async function archiveTree(id: string) {
    await fetch(`/api/trees/${id}`, { method: "DELETE" });
    await load();
  }

  async function saveSettings(event: FormEvent) {
    event.preventDefault();
    const response = await fetch("/api/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(apiForm),
    });
    setSettings(await response.json());
  }

  const hasKey = useMemo(() => Boolean(settings?.openaiApiKey), [settings]);

  return (
    <main className="page-shell">
      <section style={{ display: "flex", justifyContent: "space-between", gap: 18, alignItems: "flex-start", marginBottom: 24 }}>
        <div>
          <h1 style={{ fontSize: 34, margin: "0 0 6px" }}>Conversation Trees</h1>
          <p className="muted" style={{ margin: 0, maxWidth: 720 }}>
            Local-first tree conversations with path memory, branching, Daily Summary, and JSON export.
          </p>
        </div>
        <div className="card" style={{ padding: 12, minWidth: 260 }}>
          <div style={{ display: "flex", gap: 8, alignItems: "center", fontWeight: 800 }}>
            <KeyRound size={18} />
            API key
            <span className="muted" style={{ fontSize: 12, marginLeft: "auto" }}>
              {hasKey ? "Saved locally" : "Mock mode"}
            </span>
          </div>
        </div>
      </section>

      <section style={{ display: "grid", gridTemplateColumns: "minmax(320px, 420px) 1fr", gap: 18, alignItems: "start" }}>
        <div style={{ display: "grid", gap: 14 }}>
          <form className="card" style={{ padding: 16, display: "grid", gap: 12 }} onSubmit={createTree}>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <Plus size={18} />
              <h2 style={{ margin: 0, fontSize: 17 }}>New Tree</h2>
            </div>
            <label>
              <span className="label">Tree name</span>
              <input className="input" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="MPPI code study" />
            </label>
            <label>
              <span className="label">Description</span>
              <textarea className="textarea" value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} placeholder="What this tree is for" />
            </label>
            <label>
              <span className="label">Tree system prompt</span>
              <textarea className="textarea" value={form.defaultSystemPrompt} onChange={(event) => setForm({ ...form, defaultSystemPrompt: event.target.value })} placeholder="Optional tree-specific behavior" />
            </label>
            <button className="primary-button" disabled={creating}>
              {creating ? <Loader2 size={16} /> : <Plus size={16} />}
              Create tree
            </button>
          </form>

          <form className="card" style={{ padding: 16, display: "grid", gap: 12 }} onSubmit={saveSettings}>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <Settings size={18} />
              <h2 style={{ margin: 0, fontSize: 17 }}>Global Settings</h2>
            </div>
            <label>
              <span className="label">OpenAI API key</span>
              <input className="input" type="password" value={apiForm.openaiApiKey} onChange={(event) => setApiForm({ ...apiForm, openaiApiKey: event.target.value })} placeholder="sk-..." />
            </label>
            <label>
              <span className="label">Model</span>
              <input className="input" value={apiForm.defaultModel} onChange={(event) => setApiForm({ ...apiForm, defaultModel: event.target.value })} placeholder="gpt-4.1-mini" />
            </label>
            <label>
              <span className="label">Default system prompt</span>
              <textarea className="textarea" value={apiForm.defaultSystemPrompt} onChange={(event) => setApiForm({ ...apiForm, defaultSystemPrompt: event.target.value })} />
            </label>
            <button className="toolbar-button">
              <KeyRound size={16} />
              Save settings
            </button>
          </form>
        </div>

        <section>
          <div style={{ display: "flex", gap: 10, alignItems: "center", marginBottom: 14 }}>
            <div style={{ position: "relative", flex: 1 }}>
              <Search size={16} style={{ position: "absolute", left: 11, top: 11, color: "#697180" }} />
              <input className="input" style={{ paddingLeft: 34 }} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search trees, nodes, and summaries" />
            </div>
            {loading ? <Loader2 size={18} /> : null}
          </div>

          <div className="tree-grid">
            {trees.map((tree) => (
              <article className="card" key={tree.id} style={{ padding: 16, display: "grid", gap: 12 }}>
                <Link href={`/trees/${tree.id}`}>
                  <h3 style={{ margin: "0 0 6px", fontSize: 19 }}>{tree.name}</h3>
                  <p className="muted" style={{ margin: 0, minHeight: 42 }}>
                    {tree.description || "No description yet."}
                  </p>
                </Link>
                <dl style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, margin: 0, fontSize: 13 }}>
                  <div>
                    <dt className="muted">Nodes</dt>
                    <dd style={{ margin: 0, fontWeight: 800 }}>{tree.nodeCount}</dd>
                  </div>
                  <div>
                    <dt className="muted">Updated</dt>
                    <dd style={{ margin: 0 }}>{formatDate(tree.updatedAt)}</dd>
                  </div>
                  <div style={{ gridColumn: "1 / -1" }}>
                    <dt className="muted">Latest Daily Summary</dt>
                    <dd style={{ margin: 0 }}>{tree.lastDailySummary?.summaryDate || "None"}</dd>
                  </div>
                </dl>
                <div style={{ display: "flex", gap: 8 }}>
                  <Link className="primary-button" style={{ flex: 1 }} href={`/trees/${tree.id}`}>
                    Open
                  </Link>
                  <button className="danger-button" type="button" onClick={() => archiveTree(tree.id)} title="Archive tree">
                    <Archive size={16} />
                  </button>
                </div>
              </article>
            ))}
          </div>
        </section>
      </section>
    </main>
  );
}
