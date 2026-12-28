import { useState } from "react";
import {
  Activity,
  Check,
  Copy,
  KeyRound,
  Lock,
  Plus,
  RefreshCw,
  Send,
  Trash2,
  Webhook,
} from "lucide-react";
import {
  adminCreateApiKey,
  adminCreateWebhook,
  adminDeleteWebhook,
  adminFetchOverview,
  adminListApiKeys,
  adminListWebhookDeliveries,
  adminListWebhooks,
  adminRevokeApiKey,
  adminTestWebhook,
  type AdminOverview,
  type ApiKeyRow,
  type WebhookDeliveryRow,
  type WebhookRow,
} from "../lib/api";

const ALL_SCOPES = [
  "drops:write",
  "drops:read",
  "drops:delete",
  "crypto:use",
  "webhooks:manage",
  "requests:manage",
];

const ALL_EVENTS = [
  "drop.created",
  "drop.verified",
  "drop.downloaded",
  "drop.expired",
  "webhook.test",
];

const SESSION_KEY = "fs:dev-admin-token";

export default function DeveloperPage() {
  const [tokenInput, setTokenInput] = useState(
    () => sessionStorage.getItem(SESSION_KEY) ?? ""
  );
  const [adminToken, setAdminToken] = useState<string | null>(() =>
    sessionStorage.getItem(SESSION_KEY)
  );
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [apiKeys, setApiKeys] = useState<ApiKeyRow[]>([]);
  const [webhooks, setWebhooks] = useState<WebhookRow[]>([]);
  const [deliveries, setDeliveries] = useState<Record<string, WebhookDeliveryRow[]>>({});
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Create API key form
  const [newKeyName, setNewKeyName] = useState("");
  const [newKeyScopes, setNewKeyScopes] = useState<string[]>(["drops:write", "drops:read"]);
  const [revealedKey, setRevealedKey] = useState<string | null>(null);

  // Create Webhook form
  const [newHookUrl, setNewHookUrl] = useState("");
  const [newHookEvents, setNewHookEvents] = useState<string[]>(["drop.created", "drop.expired"]);
  const [revealedSecret, setRevealedSecret] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const loadAll = async (tok: string) => {
    setError(null);
    const [ov, keys, hooks] = await Promise.all([
      adminFetchOverview(tok),
      adminListApiKeys(tok),
      adminListWebhooks(tok),
    ]);
    setOverview(ov);
    setApiKeys(keys);
    setWebhooks(hooks);
  };

  const handleUnlock = async () => {
    if (!tokenInput.trim()) return;
    setError(null);
    try {
      await loadAll(tokenInput.trim());
      sessionStorage.setItem(SESSION_KEY, tokenInput.trim());
      setAdminToken(tokenInput.trim());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed");
    }
  };

  const handleLock = () => {
    sessionStorage.removeItem(SESSION_KEY);
    setAdminToken(null);
    setOverview(null);
    setApiKeys([]);
    setWebhooks([]);
    setRevealedKey(null);
    setRevealedSecret(null);
  };

  const handleCreateKey = async () => {
    if (!adminToken || !newKeyName.trim()) return;
    setError(null);
    try {
      const created = await adminCreateApiKey(adminToken, {
        name: newKeyName.trim(),
        scopes: newKeyScopes,
      });
      setRevealedKey(created.apiKey);
      setNewKeyName("");
      await loadAll(adminToken);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create API key");
    }
  };

  const handleRevokeKey = async (id: string) => {
    if (!adminToken) return;
    await adminRevokeApiKey(adminToken, id);
    await loadAll(adminToken);
  };

  const handleCreateWebhook = async () => {
    if (!adminToken || !newHookUrl.trim()) return;
    setError(null);
    try {
      const created = await adminCreateWebhook(adminToken, {
        url: newHookUrl.trim(),
        events: newHookEvents,
      });
      setRevealedSecret(created.secret);
      setNewHookUrl("");
      await loadAll(adminToken);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to register webhook");
    }
  };

  const handleTestHook = async (id: string) => {
    if (!adminToken) return;
    setNotice(null);
    const res = await adminTestWebhook(adminToken, id);
    setNotice(res.ok ? "Test webhook delivered!" : `Test failed: ${res.error}`);
    const list = await adminListWebhookDeliveries(adminToken, id);
    setDeliveries((prev) => ({ ...prev, [id]: list }));
  };

  const handleLoadDeliveries = async (id: string) => {
    if (!adminToken) return;
    const list = await adminListWebhookDeliveries(adminToken, id);
    setDeliveries((prev) => ({ ...prev, [id]: list }));
  };

  const handleDeleteHook = async (id: string) => {
    if (!adminToken) return;
    await adminDeleteWebhook(adminToken, id);
    await loadAll(adminToken);
  };

  const toggleItem = (list: string[], value: string) =>
    list.includes(value) ? list.filter((v) => v !== value) : [...list, value];

  const copyText = async (val: string) => {
    await navigator.clipboard?.writeText(val).catch(() => undefined);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  if (!adminToken || !overview) {
    return (
      <section className="card mx-auto max-w-md space-y-4">
        <div className="flex items-center gap-2">
          <Lock className="h-5 w-5 text-accent" />
          <h2 className="text-lg font-semibold text-fg">Developer Console</h2>
        </div>
        <p className="text-xs text-muted">
          Enter your server&apos;s <span className="font-mono text-fg">ADMIN_TOKEN</span> to manage scoped API keys, SSRF-safe HMAC webhooks, and background worker jobs. Stored in <span className="font-mono text-fg">sessionStorage</span> only.
        </p>
        <input
          type="password"
          value={tokenInput}
          onChange={(e) => setTokenInput(e.target.value)}
          placeholder="ADMIN_TOKEN..."
          className="input font-mono text-xs"
          onKeyDown={(e) => {
            if (e.key === "Enter") void handleUnlock();
          }}
        />
        <button type="button" className="btn-primary w-full" onClick={handleUnlock}>
          Unlock Console
        </button>
        {error ? (
          <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-400">
            {error}
          </div>
        ) : null}
      </section>
    );
  }

  return (
    <div className="space-y-6">
      <section className="card space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Activity className="h-5 w-5 text-accent" />
            <h2 className="text-lg font-semibold text-fg">System Overview</h2>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              className="btn-secondary py-1.5 text-xs"
              onClick={() => void loadAll(adminToken)}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </button>
            <button type="button" className="btn-secondary py-1.5 text-xs" onClick={handleLock}>
              Lock
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-border bg-bg p-3">
            <p className="text-[11px] text-muted">Active API Keys</p>
            <p className="mt-1 font-mono text-xl font-bold text-fg">{overview.counts.activeApiKeys}</p>
          </div>
          <div className="rounded-xl border border-border bg-bg p-3">
            <p className="text-[11px] text-muted">Active Webhooks</p>
            <p className="mt-1 font-mono text-xl font-bold text-fg">{overview.counts.activeWebhooks}</p>
          </div>
          <div className="rounded-xl border border-border bg-bg p-3">
            <p className="text-[11px] text-muted">Active Drops</p>
            <p className="mt-1 font-mono text-xl font-bold text-fg">
              {overview.counts.dropsByStatus.active ?? 0}
            </p>
          </div>
          <div className="rounded-xl border border-border bg-bg p-3">
            <p className="text-[11px] text-muted">Failed Jobs</p>
            <p className="mt-1 font-mono text-xl font-bold text-red-400">
              {overview.counts.jobsByStatus.failed ?? 0}
            </p>
          </div>
        </div>

        {error ? (
          <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-400">
            {error}
          </div>
        ) : null}
        {notice ? (
          <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs text-emerald-500">
            {notice}
          </div>
        ) : null}
      </section>

      {/* API KEYS */}
      <section className="card space-y-4">
        <div className="flex items-center gap-2">
          <KeyRound className="h-4 w-4 text-accent" />
          <h3 className="text-sm font-semibold text-fg">Scoped API Keys</h3>
        </div>

        <div className="space-y-3 rounded-xl border border-border bg-bg p-4">
          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              value={newKeyName}
              onChange={(e) => setNewKeyName(e.target.value)}
              placeholder="Key name (e.g. CI Pipeline)"
              className="input flex-1 text-xs"
            />
            <button type="button" className="btn-primary text-xs" onClick={handleCreateKey}>
              <Plus className="h-3.5 w-3.5" />
              Create Key
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {ALL_SCOPES.map((scope) => (
              <label key={scope} className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 py-1 font-mono text-[11px] text-fg">
                <input
                  type="checkbox"
                  checked={newKeyScopes.includes(scope)}
                  onChange={() => setNewKeyScopes((s) => toggleItem(s, scope))}
                  className="accent-accent"
                />
                {scope}
              </label>
            ))}
          </div>
          {revealedKey ? (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3">
              <span className="text-xs font-medium text-emerald-500">Copy once:</span>
              <code className="flex-1 break-all font-mono text-xs text-fg">{revealedKey}</code>
              <button type="button" className="btn-secondary px-2 py-1 text-xs" onClick={() => copyText(revealedKey)}>
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
              </button>
            </div>
          ) : null}
        </div>

        <ul className="space-y-2">
          {apiKeys.map((k) => (
            <li
              key={k.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-bg px-4 py-2.5 text-xs"
            >
              <div>
                <p className="font-semibold text-fg">
                  {k.name}{" "}
                  <span className="font-mono font-normal text-muted">({k.key_prefix}…)</span>
                </p>
                <p className="font-mono text-[11px] text-muted">
                  {k.scopes.join(", ")} · {k.revoked_at ? "Revoked" : "Active"}
                </p>
              </div>
              {!k.revoked_at ? (
                <button
                  type="button"
                  className="btn-danger px-2.5 py-1 text-xs"
                  onClick={() => void handleRevokeKey(k.id)}
                >
                  Revoke
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      </section>

      {/* WEBHOOKS */}
      <section className="card space-y-4">
        <div className="flex items-center gap-2">
          <Webhook className="h-4 w-4 text-accent" />
          <h3 className="text-sm font-semibold text-fg">HMAC Webhooks (SSRF-Protected + Retries)</h3>
        </div>

        <div className="space-y-3 rounded-xl border border-border bg-bg p-4">
          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              value={newHookUrl}
              onChange={(e) => setNewHookUrl(e.target.value)}
              placeholder="https://example.com/webhooks/file-secure"
              className="input flex-1 font-mono text-xs"
            />
            <button type="button" className="btn-primary text-xs" onClick={handleCreateWebhook}>
              <Plus className="h-3.5 w-3.5" />
              Add Webhook
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {ALL_EVENTS.map((ev) => (
              <label key={ev} className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 py-1 font-mono text-[11px] text-fg">
                <input
                  type="checkbox"
                  checked={newHookEvents.includes(ev)}
                  onChange={() => setNewHookEvents((s) => toggleItem(s, ev))}
                  className="accent-accent"
                />
                {ev}
              </label>
            ))}
          </div>
          {revealedSecret ? (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3">
              <span className="text-xs font-medium text-emerald-500">Signing secret (shown once):</span>
              <code className="flex-1 break-all font-mono text-xs text-fg">{revealedSecret}</code>
              <button type="button" className="btn-secondary px-2 py-1 text-xs" onClick={() => copyText(revealedSecret)}>
                Copy
              </button>
            </div>
          ) : null}
        </div>

        <div className="space-y-2.5">
          {webhooks.map((w) => (
            <div key={w.id} className="space-y-2 rounded-xl border border-border bg-bg p-3.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate font-mono text-fg">{w.url}</p>
                  <p className="text-[11px] text-muted">
                    {w.events.join(", ")} · {w._count?.deliveries ?? 0} deliveries
                  </p>
                </div>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    className="btn-secondary px-2.5 py-1 text-[11px]"
                    onClick={() => void handleTestHook(w.id)}
                  >
                    <Send className="h-3 w-3" />
                    Test
                  </button>
                  <button
                    type="button"
                    className="btn-secondary px-2.5 py-1 text-[11px]"
                    onClick={() => void handleLoadDeliveries(w.id)}
                  >
                    Logs
                  </button>
                  <button
                    type="button"
                    className="btn-danger px-2.5 py-1 text-[11px]"
                    onClick={() => void handleDeleteHook(w.id)}
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              </div>

              {deliveries[w.id] ? (
                <ul className="space-y-1 border-t border-border/60 pt-2">
                  {deliveries[w.id].map((d) => (
                    <li
                      key={d.id}
                      className="flex flex-wrap justify-between gap-2 font-mono text-[11px] text-muted"
                    >
                      <span>
                        #{d.id} {d.event} · attempt {d.attempt}
                      </span>
                      <span
                        className={d.status === "delivered" ? "text-emerald-500" : "text-red-400"}
                      >
                        {d.status} {d.status_code ? `(${d.status_code})` : ""}{" "}
                        {d.error_message ?? ""}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ))}
        </div>
      </section>

      {/* RECENT JOBS */}
      <section className="card space-y-3">
        <h3 className="text-sm font-semibold text-fg">Recent Background Jobs</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-left font-mono text-xs">
            <thead className="border-b border-border text-[11px] text-muted">
              <tr>
                <th className="py-2 pr-3">ID</th>
                <th className="py-2 pr-3">Type</th>
                <th className="py-2 pr-3">Drop</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2">Error</th>
              </tr>
            </thead>
            <tbody>
              {overview.recentJobs.map((j) => (
                <tr key={j.id} className="border-b border-border/40">
                  <td className="py-2 pr-3 text-muted">#{j.id}</td>
                  <td className="py-2 pr-3 text-fg">{j.job_type}</td>
                  <td className="py-2 pr-3 text-muted">{j.drop.token}</td>
                  <td
                    className={`py-2 pr-3 ${
                      j.status === "completed"
                        ? "text-emerald-500"
                        : j.status === "failed"
                          ? "text-red-400"
                          : "text-amber-500"
                    }`}
                  >
                    {j.status}
                  </td>
                  <td className="py-2 text-red-400">{j.error_message ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
