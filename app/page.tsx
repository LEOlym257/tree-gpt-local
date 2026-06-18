"use client";

import { Archive, CheckCircle2, ChevronDown, ChevronUp, KeyRound, Loader2, Plus, Search, Settings, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useEffect, useMemo, useState } from "react";
import type { ProviderConfigDto, SettingsDto, TreeSummary } from "@/types/app";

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

function statusLabel(value?: string | null) {
  return value ? value.replaceAll("_", " ") : "not configured";
}

export default function DirectoryPage() {
  const router = useRouter();
  const [trees, setTrees] = useState<TreeSummary[]>([]);
  const [settings, setSettings] = useState<SettingsDto | null>(null);
  const [providers, setProviders] = useState<ProviderConfigDto[]>([]);
  const [selectedProviderId, setSelectedProviderId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [savingProvider, setSavingProvider] = useState(false);
  const [testingProvider, setTestingProvider] = useState(false);
  const [showProviderForm, setShowProviderForm] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [providerError, setProviderError] = useState<string | null>(null);
  const [form, setForm] = useState({ name: "", description: "", defaultSystemPrompt: "" });
  const [apiForm, setApiForm] = useState({ defaultSystemPrompt: "" });
  const [providerForm, setProviderForm] = useState({
    providerType: "auto",
    displayName: "OpenAI Main",
    apiKey: "",
    baseUrl: "",
    modelName: "gpt-4.1-mini",
    defaultTemperature: "0.7",
    supportsStreaming: false,
    extraHeadersJson: "{}",
    isDefault: true,
  });

  const currentProvider = useMemo(() => providers.find((provider) => provider.isDefault) || providers[0] || null, [providers]);
  const selectedProvider = useMemo(() => providers.find((provider) => provider.id === selectedProviderId) || null, [providers, selectedProviderId]);

  function selectProvider(provider: ProviderConfigDto | null) {
    setSelectedProviderId(provider?.id || null);
    setProviderForm({
      providerType: provider?.providerType || "auto",
      displayName: provider?.displayName || "OpenAI Main",
      apiKey: "",
      baseUrl: provider?.baseUrl || "",
      modelName: provider?.modelName || "gpt-4.1-mini",
      defaultTemperature: String(provider?.defaultTemperature ?? 0.7),
      supportsStreaming: Boolean(provider?.supportsStreaming),
      extraHeadersJson: provider?.extraHeadersJson || "{}",
      isDefault: provider?.isDefault ?? providers.length === 0,
    });
  }

  async function load() {
    setLoading(true);
    const treeUrl = query.trim() ? `/api/search/trees?q=${encodeURIComponent(query)}` : "/api/trees";
    const [treeResponse, settingsResponse, providerResponse] = await Promise.all([
      fetch(treeUrl),
      fetch("/api/settings"),
      fetch("/api/provider-configs"),
    ]);

    const [nextTrees, nextSettings, nextProviders] = await Promise.all([treeResponse.json(), settingsResponse.json(), providerResponse.json()]);
    setTrees(nextTrees);
    setSettings(nextSettings);
    setProviders(nextProviders);
    setApiForm({ defaultSystemPrompt: nextSettings.defaultSystemPrompt || "" });

    if (!selectedProviderId && nextProviders.length) {
      selectProvider(nextProviders.find((provider: ProviderConfigDto) => provider.isDefault) || nextProviders[0]);
    }
    setLoading(false);
  }

  useEffect(() => {
    const handle = setTimeout(load, 180);
    return () => clearTimeout(handle);
  }, [query]);

  useEffect(() => {
    if (providerForm.providerType !== "auto") return;
    const handle = setTimeout(async () => {
      const response = await fetch("/api/provider-configs/auto-detect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(providerForm),
      });
      const data = await response.json();
      setProviderForm((current) => (current.providerType === "auto" ? { ...current, providerType: data.providerType } : current));
    }, 700);
    return () => clearTimeout(handle);
  }, [providerForm.providerType, providerForm.apiKey, providerForm.baseUrl, providerForm.extraHeadersJson]);

  async function createTree(event: FormEvent) {
    event.preventDefault();
    const name = form.name.trim();
    if (!name) {
      setCreateError("Tree name is required.");
      return;
    }

    setCreateError(null);
    setCreating(true);
    try {
      const response = await fetch("/api/trees", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, name }),
      });
      const tree = await response.json();

      if (!response.ok || !tree?.id) {
        throw new Error(tree?.error || "Tree was not created.");
      }

      router.push(`/trees/${tree.id}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Tree creation failed.";
      setCreateError(message);
      await load();
    } finally {
      setCreating(false);
    }
  }

  async function archiveTree(id: string) {
    await fetch(`/api/trees/${id}`, { method: "DELETE" });
    await load();
  }

  async function saveSettings() {
    const response = await fetch("/api/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(apiForm),
    });
    setSettings(await response.json());
  }

  async function saveProvider(event: FormEvent) {
    event.preventDefault();
    setProviderError(null);
    setSavingProvider(true);
    try {
      const body: Record<string, unknown> = {
        ...providerForm,
        providerType: providerForm.providerType,
        defaultTemperature: Number(providerForm.defaultTemperature || 0.7),
      };
      if (selectedProviderId && !providerForm.apiKey.trim()) delete body.apiKey;

      const response = await fetch(selectedProviderId ? `/api/provider-configs/${selectedProviderId}` : "/api/provider-configs", {
        method: selectedProviderId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const saved = await response.json();
      if (!response.ok || !saved?.id) throw new Error(saved?.error || "Provider was not saved.");

      setSelectedProviderId(saved.id);
      await saveSettings();
      await load();
    } catch (error) {
      setProviderError(error instanceof Error ? error.message : "Provider save failed.");
    } finally {
      setSavingProvider(false);
    }
  }

  async function testProvider() {
    if (!selectedProviderId) return;
    setTestingProvider(true);
    const response = await fetch(`/api/provider-configs/${selectedProviderId}/test`, { method: "POST" });
    const tested = await response.json();
    setProviders((current) => current.map((provider) => (provider.id === tested.id ? tested : provider)));
    setTestingProvider(false);
  }

  async function setDefaultProvider() {
    if (!selectedProviderId) return;
    const response = await fetch(`/api/provider-configs/${selectedProviderId}/set-default`, { method: "POST" });
    const updated = await response.json();
    setProviders((current) => current.map((provider) => ({ ...provider, isDefault: provider.id === updated.id })));
  }

  return (
    <main className="page-shell directory-page">
      <section className="directory-header">
        <div>
          <h1>Conversation Trees</h1>
          <p className="muted">Local-first tree conversations with path memory, branching, Daily Summary, and JSON export.</p>
        </div>
        <section className="status-card">
          <div className="status-card-title">
            <ShieldCheck size={18} />
            API Provider
          </div>
          <div className="status-card-main">{currentProvider?.displayName || "No provider configured"}</div>
          <div className="status-card-meta">
            <span>{currentProvider?.modelName || "Mock Mode"}</span>
            <span>{statusLabel(currentProvider?.lastStatus)}</span>
          </div>
        </section>
      </section>

      <section className="directory-grid">
        <section className="directory-main">
          <section className="card search-card">
            <div className="card-heading">
              <div>
                <h2>Structured Search</h2>
                <p className="muted">Find trees by names, node titles, extracted concepts, and research-log terms.</p>
              </div>
              {loading ? <Loader2 size={18} /> : null}
            </div>
            <div className="search-control">
              <Search size={16} />
              <input className="input" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search your trees, nodes, and concepts..." />
            </div>
          </section>

          <section className="tree-list-section">
            <div className="section-title-row">
              <h2>Your Trees</h2>
              <span className="muted">{trees.length} visible</span>
            </div>

            {trees.length ? (
              <div className="tree-grid">
                {trees.map((tree) => (
                  <article className="card tree-card" key={tree.id}>
                    <Link className="tree-card-main" href={`/trees/${tree.id}`}>
                      <h3>{tree.name}</h3>
                      <p className="muted">{tree.description || "No description yet."}</p>
                      {query.trim() && tree.searchReason ? <p className="search-reason">{tree.searchReason}</p> : null}
                    </Link>
                    {query.trim() && (tree.matchedNodeTitles?.length || tree.matchedTerms?.length) ? (
                      <div className="term-strip">
                        {(tree.matchedNodeTitles || []).slice(0, 3).map((title) => (
                          <span className="term-chip strong" key={title}>
                            {title}
                          </span>
                        ))}
                        {(tree.matchedTerms || []).slice(0, 5).map((term) => (
                          <span className="term-chip" key={term}>
                            {term}
                          </span>
                        ))}
                      </div>
                    ) : tree.topConceptTerms?.length ? (
                      <div className="term-strip">
                        {tree.topConceptTerms.slice(0, 6).map((term) => (
                          <span className="term-chip" key={term}>
                            {term}
                          </span>
                        ))}
                      </div>
                    ) : null}
                    <dl className="tree-meta-grid">
                      <div>
                        <dt>Nodes</dt>
                        <dd>{tree.nodeCount}</dd>
                      </div>
                      <div>
                        <dt>Updated</dt>
                        <dd>{formatDate(tree.updatedAt)}</dd>
                      </div>
                      <div>
                        <dt>Latest Node</dt>
                        <dd>{tree.latestNodeTitle || "None"}</dd>
                      </div>
                      <div>
                        <dt>Provider / Model</dt>
                        <dd>
                          {tree.defaultProviderConfig?.displayName || currentProvider?.displayName || "Mock Mode"} /{" "}
                          {tree.defaultModelName || tree.defaultProviderConfig?.modelName || currentProvider?.modelName || "mock"}
                        </dd>
                      </div>
                      <div>
                        <dt>Latest Daily Summary</dt>
                        <dd>{tree.lastDailySummary?.summaryDate || "None"}</dd>
                      </div>
                    </dl>
                    <div className="tree-card-actions">
                      <Link className="primary-button" href={`/trees/${tree.id}`}>
                        Open Tree
                      </Link>
                      <button className="danger-button icon-button" type="button" onClick={() => archiveTree(tree.id)} title="Archive Tree">
                        <Archive size={16} />
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              <section className="card empty-state">
                <h3>No trees yet</h3>
                <p className="muted">Create a tree from the New Tree card. Provider setup is optional and does not block local tree creation.</p>
              </section>
            )}
          </section>
        </section>

        <aside className="directory-sidebar">
          <form className="card side-card" onSubmit={createTree}>
            <div className="card-heading compact">
              <h2>New Tree</h2>
              <Plus size={18} />
            </div>
            <label className="form-field">
              <span className="label">Tree name</span>
              <input className="input" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="MPPI code study" />
            </label>
            <label className="form-field">
              <span className="label">Description</span>
              <textarea className="textarea compact-textarea" value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} placeholder="What this tree is for" />
            </label>
            <label className="form-field">
              <span className="label">Tree system prompt</span>
              <textarea
                className="textarea compact-textarea"
                value={form.defaultSystemPrompt}
                onChange={(event) => setForm({ ...form, defaultSystemPrompt: event.target.value })}
                placeholder="Optional tree-specific behavior"
              />
            </label>
            {createError ? <p className="form-error">{createError}</p> : null}
            <button className="primary-button full-width-button" type="submit" disabled={creating}>
              {creating ? <Loader2 size={16} /> : <Plus size={16} />}
              Create Tree
            </button>
          </form>

          <section className="card side-card provider-card">
            <div className="card-heading compact">
              <div>
                <h2>API Provider</h2>
                <p className="muted">{currentProvider ? `${currentProvider.displayName} / ${currentProvider.modelName}` : "Mock Mode"}</p>
              </div>
              <Settings size={18} />
            </div>
            <div className="provider-status-grid">
              <div>
                <span className="label">Status</span>
                <strong>{statusLabel(currentProvider?.lastStatus)}</strong>
              </div>
              <div>
                <span className="label">Mode</span>
                <strong>{currentProvider ? "Provider" : "Mock"}</strong>
              </div>
            </div>
            <div className="button-row">
              <button className="toolbar-button" type="button" onClick={() => setShowProviderForm((value) => !value)}>
                {showProviderForm ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                Manage Providers
              </button>
              <button className="toolbar-button" type="button" onClick={testProvider} disabled={!selectedProviderId || testingProvider}>
                {testingProvider ? <Loader2 size={16} /> : <CheckCircle2 size={16} />}
                Test Connection
              </button>
            </div>

            {showProviderForm ? (
              <form className="provider-form" onSubmit={saveProvider}>
                {providers.length ? (
                  <label className="form-field">
                    <span className="label">Saved providers</span>
                    <select
                      className="select"
                      value={selectedProviderId || ""}
                      onChange={(event) => {
                        const provider = providers.find((item) => item.id === event.target.value) || null;
                        selectProvider(provider);
                      }}
                    >
                      {providers.map((provider) => (
                        <option key={provider.id} value={provider.id}>
                          {provider.isDefault ? "Default - " : ""}
                          {provider.displayName} - {provider.modelName}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
                <button className="ghost-button full-width-button" type="button" onClick={() => selectProvider(null)}>
                  <Plus size={16} />
                  New Provider
                </button>
                <label className="form-field">
                  <span className="label">Provider Type</span>
                  <select className="select" value={providerForm.providerType} onChange={(event) => setProviderForm({ ...providerForm, providerType: event.target.value })}>
                    <option value="auto">Auto Detect</option>
                    <option value="openai_official">OpenAI Official</option>
                    <option value="openai_compatible">OpenAI-compatible</option>
                    <option value="custom_endpoint">Custom Endpoint</option>
                  </select>
                </label>
                <label className="form-field">
                  <span className="label">Display Name</span>
                  <input className="input" value={providerForm.displayName} onChange={(event) => setProviderForm({ ...providerForm, displayName: event.target.value })} />
                </label>
                <label className="form-field">
                  <span className="label">API Key {selectedProviderId ? "(leave blank to keep saved key)" : ""}</span>
                  <input className="input" type="password" value={providerForm.apiKey} onChange={(event) => setProviderForm({ ...providerForm, apiKey: event.target.value })} placeholder="sk-..." />
                </label>
                {selectedProvider ? <p className="muted small-text">Saved key: {selectedProvider.apiKeyEncryptedOrLocal || "None"}</p> : null}
                <label className="form-field">
                  <span className="label">Base URL</span>
                  <input className="input" value={providerForm.baseUrl} onChange={(event) => setProviderForm({ ...providerForm, baseUrl: event.target.value })} placeholder="https://api.openai.com/v1" />
                </label>
                <label className="form-field">
                  <span className="label">Model Name</span>
                  <input className="input" value={providerForm.modelName} onChange={(event) => setProviderForm({ ...providerForm, modelName: event.target.value })} placeholder="gpt-4.1-mini" />
                </label>
                <div className="provider-inline-grid">
                  <label className="form-field">
                    <span className="label">Temperature</span>
                    <input
                      className="input"
                      type="number"
                      min="0"
                      max="2"
                      step="0.1"
                      value={providerForm.defaultTemperature}
                      onChange={(event) => setProviderForm({ ...providerForm, defaultTemperature: event.target.value })}
                    />
                  </label>
                  <label className="checkbox-field">
                    <input type="checkbox" checked={providerForm.supportsStreaming} onChange={(event) => setProviderForm({ ...providerForm, supportsStreaming: event.target.checked })} />
                    Streaming
                  </label>
                </div>
                <label className="form-field">
                  <span className="label">Default system prompt</span>
                  <textarea className="textarea compact-textarea" value={apiForm.defaultSystemPrompt} onChange={(event) => setApiForm({ ...apiForm, defaultSystemPrompt: event.target.value })} />
                </label>
                {providerError ? <p className="form-error">{providerError}</p> : null}
                <div className="button-row">
                  <button className="primary-button" type="submit" disabled={savingProvider}>
                    {savingProvider ? <Loader2 size={16} /> : <KeyRound size={16} />}
                    Save Provider
                  </button>
                  <button className="toolbar-button" type="button" onClick={setDefaultProvider} disabled={!selectedProviderId}>
                    Set as Default
                  </button>
                </div>
              </form>
            ) : null}
          </section>
        </aside>
      </section>
    </main>
  );
}
