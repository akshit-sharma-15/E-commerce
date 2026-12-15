import test from 'node:test';
import assert from 'node:assert/strict';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { NikeAgentHttpClient, createNikeMcpServer, startHttpServer } from '../index.js';

test('NikeAgentHttpClient performs strict token exchange and caches Bearer JWT', async () => {
  const calls = [];
  const mockFetch = async (url, init) => {
    calls.push({ url, init });
    if (url.endsWith('/api/agent/login')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ token: 'agent-jwt-123', expiresIn: 3600 }),
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({ count: 2, inventory: [] }),
    };
  };

  const client = new NikeAgentHttpClient({
    baseUrl: 'http://localhost:4000',
    apiKey: 'nk_agent_ro_demo_3c8e1d5a7b9f4206',
    fetchImpl: mockFetch,
  });

  const first = await client.request('/api/agent/inventory?lowStock=true');
  assert.equal(first.ok, true);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].url, 'http://localhost:4000/api/agent/login');
  assert.equal(calls[1].init.headers.Authorization, 'Bearer agent-jwt-123');

  // Second request should reuse cached JWT without hitting /login again
  await client.request('/api/agent/catalog');
  assert.equal(calls.length, 3);
  assert.equal(calls[2].init.headers.Authorization, 'Bearer agent-jwt-123');
});

test('MCP v2 server handles initialize, tools/list, and tools/call over InMemoryTransport', async () => {
  const mockFetch = async (url, init) => {
    if (url.endsWith('/api/agent/login')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ token: 'ro-jwt', expiresIn: 3600 }),
      };
    }
    if (url.includes('/api/agent/inventory/update')) {
      return {
        ok: false,
        status: 403,
        json: async () => ({
          error: 'Forbidden',
          message: 'Insufficient agent scope (requires agent_manager)',
          agentRole: 'agent_readonly',
        }),
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({ count: 1, inventory: [{ sku: 'NK-002', stock: 9 }] }),
    };
  };

  const client = new NikeAgentHttpClient({
    baseUrl: 'http://localhost:4000',
    apiKey: 'nk_agent_ro_demo_3c8e1d5a7b9f4206',
    fetchImpl: mockFetch,
  });

  const server = createNikeMcpServer(client);
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const received = [];
  clientTransport.onmessage = (msg) => received.push(msg);

  await server.connect(serverTransport);
  await clientTransport.start();

  // 1. Initialize
  await clientTransport.send({
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: {
      protocolVersion: '2025-03-26',
      capabilities: {},
      clientInfo: { name: 'test-client', version: '1.0.0' },
    },
  });
  await clientTransport.send({
    jsonrpc: '2.0',
    method: 'notifications/initialized',
  });

  // 2. List tools
  await clientTransport.send({
    jsonrpc: '2.0',
    id: 2,
    method: 'tools/list',
    params: {},
  });

  // 3. Call get_inventory
  await clientTransport.send({
    jsonrpc: '2.0',
    id: 3,
    method: 'tools/call',
    params: { name: 'get_inventory', arguments: { lowStock: true } },
  });

  // 4. Call update_stock (should return isError: true on 403)
  await clientTransport.send({
    jsonrpc: '2.0',
    id: 4,
    method: 'tools/call',
    params: { name: 'update_stock', arguments: { sku: 'NK-001', deltaOrAbsolute: 10, mode: 'delta' } },
  });

  await new Promise((r) => setTimeout(r, 80));

  const listResp = received.find((m) => m.id === 2);
  assert.ok(listResp?.result?.tools);
  const toolNames = listResp.result.tools.map((t) => t.name).sort();
  assert.deepEqual(toolNames, ['get_catalog', 'get_inventory', 'get_sales_report', 'update_stock']);

  const invResp = received.find((m) => m.id === 3);
  assert.equal(invResp.result.isError, undefined);
  assert.match(invResp.result.content[0].text, /NK-002/);

  const updResp = received.find((m) => m.id === 4);
  assert.equal(updResp.result.isError, true);
  assert.match(updResp.result.content[0].text, /Insufficient agent scope/);

  await server.close();
});

test('MCP v2 HTTP server exposes /health and /mcp endpoints for Render', async () => {
  const httpServer = startHttpServer({ port: 0, host: '127.0.0.1' });
  await new Promise((resolve) => httpServer.once('listening', resolve));
  const { port } = httpServer.address();

  try {
    const healthRes = await fetch(`http://127.0.0.1:${port}/health`);
    assert.equal(healthRes.status, 200);
    const healthData = await healthRes.json();
    assert.equal(healthData.status, 'ok');
    assert.equal(healthData.endpoints.mcp, '/mcp');

    const mcpRes = await fetch(`http://127.0.0.1:${port}/mcp`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-03-26',
          capabilities: {},
          clientInfo: { name: 'render-health-probe', version: '1.0.0' },
        },
      }),
    });
    assert.equal(mcpRes.status, 200);
    const bodyText = await mcpRes.text();
    assert.match(bodyText, /nike-agentic-admin-mcp/);
  } finally {
    await new Promise((resolve) => httpServer.close(resolve));
  }
});
