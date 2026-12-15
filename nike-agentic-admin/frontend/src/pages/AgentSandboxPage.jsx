import React, { useEffect, useState } from 'react';
import {
  KeyRound,
  Play,
  ShieldAlert,
  Copy,
  Check,
  Terminal,
  Plus,
  RefreshCw,
} from 'lucide-react';
import { apiFetch, apiUrl, getPublicBackendBaseUrl } from '../utils/api';
import { can, PERMISSIONS } from '../utils/rbac';
import { useToast } from '../context/ToastContext';

const ENDPOINTS = [
  {
    id: 'catalog',
    method: 'GET',
    path: '/api/agent/catalog',
    title: 'Get Catalog',
    description: 'Lists SKUs, categories, pricing, and product status.',
    scope: 'agent_readonly | agent_manager',
  },
  {
    id: 'inventory',
    method: 'GET',
    path: '/api/agent/inventory?lowStock=true',
    title: 'Get Low-Stock Inventory',
    description: 'Returns live inventory levels and low-stock flags.',
    scope: 'agent_readonly | agent_manager',
  },
  {
    id: 'update',
    method: 'POST',
    path: '/api/agent/inventory/update',
    title: 'Update SKU Stock',
    description: 'Mutates SKU stock (requires agent_manager Bearer JWT).',
    scope: 'agent_manager only',
    defaultBody: JSON.stringify({ sku: 'NK-001', deltaOrAbsolute: 5, mode: 'delta' }, null, 2),
  },
  {
    id: 'sales',
    method: 'GET',
    path: '/api/agent/sales',
    title: 'Get Sales Summary',
    description: 'Returns revenue metrics and recent order ledger.',
    scope: 'agent_readonly | agent_manager',
  },
];

export default function AgentSandboxPage({ userRole, onInventoryMutated }) {
  const { addToast } = useToast();
  const [keys, setKeys] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [selectedApiKey, setSelectedApiKey] = useState('');
  const [agentJwt, setAgentJwt] = useState('');
  const [agentMeta, setAgentMeta] = useState(null);
  const [updateBody, setUpdateBody] = useState(ENDPOINTS[2].defaultBody);
  const [responsePanel, setResponsePanel] = useState(null);
  const [copiedId, setCopiedId] = useState('');
  const [newKeyName, setNewKeyName] = useState('');
  const [newKeyRole, setNewKeyRole] = useState('agent_readonly');

  const canManageKeys = can(userRole, PERMISSIONS.MANAGE_AGENT_KEYS);

  async function loadSandboxData() {
    try {
      const [keysRes, auditRes] = await Promise.all([
        apiFetch('/api/agent/keys'),
        apiFetch('/api/audit'),
      ]);
      setKeys(keysRes.keys || []);
      setAuditLogs(auditRes.logs || []);
      if (!selectedApiKey && keysRes.keys?.length) {
        const firstDemo = keysRes.keys.find((k) => k.demoKey);
        if (firstDemo) setSelectedApiKey(firstDemo.demoKey);
      }
    } catch (err) {
      addToast(err.message, 'error');
    }
  }

  useEffect(() => {
    loadSandboxData();
  }, []);

  async function exchangeToken(overrideKey) {
    const apiKey = overrideKey ?? selectedApiKey;
    if (!apiKey) {
      addToast('Select or paste an Agent API Key first.', 'error');
      return null;
    }
    const start = performance.now();
    const res = await fetch(apiUrl('/api/agent/login'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiKey }),
    });
    const latency = Math.round(performance.now() - start);
    const data = await res.json().catch(() => ({}));
    setResponsePanel({
      title: 'POST /api/agent/login (Strict Token Exchange)',
      status: res.status,
      latency,
      body: data,
    });
    if (res.ok && data.token) {
      setAgentJwt(data.token);
      setAgentMeta(data.agent);
      addToast(`Exchanged key for ${data.agent.role} Bearer JWT`, 'success');
      loadSandboxData();
      return data.token;
    }
    addToast(data.error || 'Token exchange failed', 'error');
    return null;
  }

  async function callEndpoint(ep, overrideToken) {
    const token = overrideToken ?? agentJwt;
    const start = performance.now();
    const res = await fetch(apiUrl(ep.path), {
      method: ep.method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: ep.method === 'POST' ? updateBody : undefined,
    });
    const latency = Math.round(performance.now() - start);
    const data = await res.json().catch(() => ({}));
    setResponsePanel({
      title: `${ep.method} ${ep.path}`,
      status: res.status,
      latency,
      body: data,
    });
    if (res.ok && ep.id === 'update' && onInventoryMutated) {
      onInventoryMutated();
    }
    loadSandboxData();
  }

  async function handleTestRbacBlock() {
    const roKey = keys.find((k) => k.role === 'agent_readonly' && k.demoKey)?.demoKey;
    if (!roKey) {
      addToast('Seeded agent_readonly demo key not found.', 'error');
      return;
    }
    setSelectedApiKey(roKey);
    const roToken = await exchangeToken(roKey);
    if (roToken) {
      await callEndpoint(ENDPOINTS[2], roToken);
    }
  }

  async function handleCreateKey(e) {
    e.preventDefault();
    if (!newKeyName.trim()) return;
    try {
      const res = await apiFetch('/api/agent/keys', {
        method: 'POST',
        body: JSON.stringify({ name: newKeyName.trim(), role: newKeyRole }),
      });
      setSelectedApiKey(res.plaintextKey);
      setNewKeyName('');
      addToast(`Created key: ${res.plaintextKey} (copied to token exchange input)`, 'success');
      loadSandboxData();
    } catch (err) {
      addToast(err.message, 'error');
    }
  }

  async function handleToggleKey(key) {
    try {
      await apiFetch(`/api/agent/keys/${key.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !key.isActive }),
      });
      addToast(
        `${key.isActive ? 'Revoked' : 'Activated'} agent key ${key.keyPrefix}...`,
        'info'
      );
      loadSandboxData();
    } catch (err) {
      addToast(err.message, 'error');
    }
  }

  function buildCurl(ep) {
    const baseUrl = getPublicBackendBaseUrl();
    const tokenPlaceholder = agentJwt || '<AGENT_BEARER_JWT>';
    if (ep.method === 'POST') {
      const compactBody = updateBody.replace(/\s+/g, ' ').trim();
      return `curl -X POST "${baseUrl}${ep.path}" -H "Authorization: Bearer ${tokenPlaceholder}" -H "Content-Type: application/json" -d '${compactBody}'`;
    }
    return `curl "${baseUrl}${ep.path}" -H "Authorization: Bearer ${tokenPlaceholder}"`;
  }

  function buildLoginCurl() {
    const baseUrl = getPublicBackendBaseUrl();
    const key = selectedApiKey || '<AGENT_API_KEY>';
    return `curl -X POST "${baseUrl}/api/agent/login" -H "Content-Type: application/json" -d '{"apiKey":"${key}"}'`;
  }

  function copyValue(id, val) {
    navigator.clipboard.writeText(val);
    setCopiedId(id);
    setTimeout(() => setCopiedId(''), 1500);
  }

  return (
    <div className="space-y-6">
      {/* Agent Credentials + Token Exchange */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-2xl border border-neutral-200 bg-white p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-neutral-900">
                Agent Credentials (Seeded & Managed)
              </h2>
              <p className="text-xs text-neutral-500 mt-0.5">
                Strict Token Exchange: API keys must be exchanged at{' '}
                <code className="font-mono">/api/agent/login</code> for a short-lived Bearer JWT.
              </p>
            </div>
            <KeyRound className="h-4 w-4 text-neutral-400" />
          </div>

          <div className="space-y-2.5">
            {keys.map((k) => (
              <div
                key={k.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-neutral-200 bg-[#FAFAFA] p-3"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-medium text-neutral-900 truncate">{k.name}</span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-mono font-semibold ${
                        k.role === 'agent_manager'
                          ? 'bg-orange-100 text-orange-800'
                          : 'bg-neutral-200 text-neutral-700'
                      }`}
                    >
                      {k.role}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                        k.isActive
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-red-50 text-red-700'
                      }`}
                    >
                      {k.isActive ? 'Active' : 'Revoked'}
                    </span>
                  </div>
                  <div className="mt-1 font-mono text-[11px] text-neutral-500 truncate">
                    {k.demoKey || `${k.keyPrefix}...`}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {k.demoKey && (
                    <>
                      <button
                        type="button"
                        onClick={() => setSelectedApiKey(k.demoKey)}
                        className="rounded-lg border border-neutral-200 bg-white px-2.5 py-1 text-[11px] font-medium text-neutral-700 hover:border-neutral-900"
                      >
                        Use Key
                      </button>
                      <button
                        type="button"
                        onClick={() => copyValue(k.id, k.demoKey)}
                        className="rounded-lg border border-neutral-200 bg-white p-1.5 text-neutral-500 hover:text-neutral-900"
                        title="Copy API key"
                      >
                        {copiedId === k.id ? (
                          <Check className="h-3.5 w-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </>
                  )}
                  {canManageKeys && (
                    <button
                      type="button"
                      onClick={() => handleToggleKey(k)}
                      className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium ${
                        k.isActive
                          ? 'border-red-200 bg-white text-red-600 hover:bg-red-50'
                          : 'border-emerald-200 bg-white text-emerald-700 hover:bg-emerald-50'
                      }`}
                    >
                      {k.isActive ? 'Revoke' : 'Activate'}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          {canManageKeys && (
            <form onSubmit={handleCreateKey} className="pt-2 border-t border-neutral-100 flex gap-2">
              <input
                type="text"
                value={newKeyName}
                onChange={(e) => setNewKeyName(e.target.value)}
                placeholder="New agent key name..."
                className="flex-1 rounded-lg border border-neutral-200 px-3 py-1.5 text-xs focus:border-neutral-900 focus:outline-none"
              />
              <select
                value={newKeyRole}
                onChange={(e) => setNewKeyRole(e.target.value)}
                className="rounded-lg border border-neutral-200 bg-white px-2 py-1.5 text-xs"
              >
                <option value="agent_readonly">agent_readonly</option>
                <option value="agent_manager">agent_manager</option>
              </select>
              <button
                type="submit"
                className="inline-flex items-center gap-1 rounded-lg bg-neutral-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-neutral-800"
              >
                <Plus className="h-3.5 w-3.5" />
                Mint
              </button>
            </form>
          )}
        </div>

        {/* Step 1: Exchange API Key -> Agent Bearer JWT */}
        <div className="rounded-2xl border border-neutral-200 bg-white p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-neutral-900">
                1. Token Exchange (<code className="font-mono">POST /api/agent/login</code>)
              </h2>
              <p className="text-xs text-neutral-500 mt-0.5">
                Acquire a 1-hour scoped Agent Bearer JWT before calling agent endpoints.
              </p>
            </div>
            <button
              type="button"
              onClick={handleTestRbacBlock}
              className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-100"
            >
              <ShieldAlert className="h-3.5 w-3.5" />
              Test RBAC Block (403)
            </button>
          </div>

          <div className="flex gap-2">
            <input
              type="text"
              value={selectedApiKey}
              onChange={(e) => setSelectedApiKey(e.target.value)}
              placeholder="Paste Agent API Key..."
              className="flex-1 rounded-lg border border-neutral-200 px-3 py-2 text-xs font-mono focus:border-neutral-900 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => exchangeToken()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-neutral-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-neutral-800"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Exchange JWT
            </button>
          </div>

          <div className="rounded-xl border border-neutral-200 bg-[#FAFAFA] p-3 space-y-1.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-medium text-neutral-600">Active Agent Bearer JWT</span>
              {agentMeta && (
                <span className="font-mono font-semibold text-neutral-900">
                  Scope: {agentMeta.role}
                </span>
              )}
            </div>
            <div className="font-mono text-[11px] text-neutral-500 break-all max-h-16 overflow-auto">
              {agentJwt || 'No Agent JWT issued yet — click Exchange JWT above.'}
            </div>
          </div>

          <div className="rounded-xl border border-neutral-200 bg-[#FAFAFA] p-2.5 flex items-center justify-between gap-2">
            <code className="font-mono text-[11px] text-neutral-600 truncate">
              {buildLoginCurl()}
            </code>
            <button
              type="button"
              onClick={() => copyValue('curl-login', buildLoginCurl())}
              className="rounded-md border border-neutral-200 bg-white p-1 text-neutral-500 hover:text-neutral-900 shrink-0"
              title="Copy curl command"
            >
              {copiedId === 'curl-login' ? (
                <Check className="h-3 w-3 text-emerald-600" />
              ) : (
                <Copy className="h-3 w-3" />
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Step 2: Interactive Endpoint Cards + Response Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="space-y-3">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
            2. Agent Endpoints
          </h3>
          {ENDPOINTS.map((ep) => (
            <div
              key={ep.id}
              className="rounded-2xl border border-neutral-200 bg-white p-4 space-y-3"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                        ep.method === 'POST'
                          ? 'bg-orange-100 text-orange-800'
                          : 'bg-neutral-100 text-neutral-700'
                      }`}
                    >
                      {ep.method}
                    </span>
                    <code className="font-mono text-xs font-medium text-neutral-900">
                      {ep.path}
                    </code>
                  </div>
                  <p className="mt-1 text-xs text-neutral-500">
                    {ep.description} · Scope: <span className="font-mono">{ep.scope}</span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => callEndpoint(ep)}
                  className="inline-flex items-center gap-1 rounded-lg bg-neutral-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-neutral-800 shrink-0"
                >
                  <Play className="h-3 w-3" />
                  Send
                </button>
              </div>

              {ep.method === 'POST' && (
                <textarea
                  rows={3}
                  value={updateBody}
                  onChange={(e) => setUpdateBody(e.target.value)}
                  className="w-full rounded-lg border border-neutral-200 bg-[#FAFAFA] p-2.5 font-mono text-xs text-neutral-800 focus:border-neutral-900 focus:outline-none"
                />
              )}

              <div className="rounded-lg border border-neutral-100 bg-[#FAFAFA] px-2.5 py-1.5 flex items-center justify-between gap-2">
                <code className="font-mono text-[10px] text-neutral-500 truncate">
                  {buildCurl(ep)}
                </code>
                <button
                  type="button"
                  onClick={() => copyValue(`curl-${ep.id}`, buildCurl(ep))}
                  className="text-neutral-400 hover:text-neutral-900 shrink-0"
                  title="Copy curl snippet"
                >
                  {copiedId === `curl-${ep.id}` ? (
                    <Check className="h-3 w-3 text-emerald-600" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                </button>
              </div>
            </div>
          ))}
        </div>

        {/* Live Payload & Status Inspector */}
        <div className="rounded-2xl border border-neutral-200 bg-white p-5 flex flex-col space-y-3">
          <div className="flex items-center justify-between border-b border-neutral-100 pb-3">
            <div className="flex items-center gap-2">
              <Terminal className="h-4 w-4 text-neutral-500" />
              <span className="text-sm font-medium text-neutral-900">
                {responsePanel ? responsePanel.title : 'Response Inspector'}
              </span>
            </div>
            {responsePanel && (
              <div className="flex items-center gap-2">
                <span
                  className={`rounded-full px-2.5 py-0.5 font-mono text-[11px] font-semibold ${
                    responsePanel.status >= 200 && responsePanel.status < 300
                      ? 'bg-emerald-50 text-emerald-700'
                      : 'bg-red-50 text-red-700'
                  }`}
                >
                  HTTP {responsePanel.status}
                </span>
                <span className="font-mono text-[11px] text-neutral-400">
                  {responsePanel.latency}ms
                </span>
              </div>
            )}
          </div>

          <pre className="flex-1 rounded-xl border border-neutral-100 bg-[#FAFAFA] p-4 font-mono text-xs text-neutral-800 overflow-auto max-h-[460px]">
            {responsePanel
              ? JSON.stringify(responsePanel.body, null, 2)
              : '// Exchange an API Key for a Bearer JWT, then click "Send" or "Test RBAC Block (403)" to inspect live JSON payloads.'}
          </pre>
        </div>
      </div>

      {/* Audit Log Trail */}
      <div className="rounded-2xl border border-neutral-200 bg-white p-5 space-y-3">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
          Recent Security & Operations Audit Log
        </h3>
        <div className="overflow-x-auto max-h-60">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-neutral-100 text-neutral-500">
              <tr>
                <th className="py-2 pr-3">Actor</th>
                <th className="py-2 pr-3">Identifier</th>
                <th className="py-2 pr-3">Action</th>
                <th className="py-2 pr-3">SKU</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100">
              {auditLogs.slice(0, 15).map((log) => (
                <tr key={log.id}>
                  <td className="py-2 pr-3 font-mono text-[11px] text-neutral-600">
                    {log.actorType}
                  </td>
                  <td className="py-2 pr-3 text-neutral-800">{log.actorIdentifier}</td>
                  <td className="py-2 pr-3 font-mono">{log.action}</td>
                  <td className="py-2 pr-3 font-mono text-neutral-600">{log.targetSku || '—'}</td>
                  <td className="py-2 pr-3">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        log.status === 'SUCCESS'
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-red-50 text-red-700'
                      }`}
                    >
                      {log.status}
                    </span>
                  </td>
                  <td className="py-2 text-neutral-500">{log.details}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
