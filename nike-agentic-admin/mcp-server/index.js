import http from 'node:http';
import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import * as z from 'zod';

const BASE_URL = (process.env.NIKE_ADMIN_URL || 'http://127.0.0.1:3000').replace(/\/+$/, '');
const AGENT_API_KEY = process.env.NIKE_AGENT_API_KEY || '';

export class NikeAgentHttpClient {
  constructor({ baseUrl = BASE_URL, apiKey = AGENT_API_KEY, fetchImpl = fetch } = {}) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.apiKey = apiKey;
    this.fetchImpl = fetchImpl;
    this.cachedToken = null;
    this.tokenExpiresAt = 0;
  }

  async exchangeToken(forceRefresh = false) {
    if (!this.apiKey) {
      throw new Error('NIKE_AGENT_API_KEY environment variable is required.');
    }
    if (!forceRefresh && this.cachedToken && Date.now() < this.tokenExpiresAt - 30_000) {
      return this.cachedToken;
    }

    const res = await this.fetchImpl(`${this.baseUrl}/api/agent/token`, {
      method: 'POST',
      headers: {
        'x-agent-api-key': this.apiKey,
      },
    });

    if (!res.ok) {
      const body = await res.text();
      throw new Error(`Failed to exchange agent token (${res.status}): ${body}`);
    }

    const data = await res.json();
    this.cachedToken = data.token;
    const ttlMs = (Number(data.expiresInSeconds) || 900) * 1000;
    this.tokenExpiresAt = Date.now() + ttlMs;
    return this.cachedToken;
  }

  async request(path, { method = 'GET', query = null, body = null, retryOnAuth = true } = {}) {
    const token = await this.exchangeToken(false);
    const url = new URL(`${this.baseUrl}${path}`);
    if (query) {
      for (const [key, value] of Object.entries(query)) {
        if (value !== undefined && value !== null && value !== '') {
          url.searchParams.set(key, String(value));
        }
      }
    }

    const headers = {
      Authorization: `Bearer ${token}`,
    };
    if (body !== null) {
      headers['Content-Type'] = 'application/json';
    }

    const res = await this.fetchImpl(url.toString(), {
      method,
      headers,
      body: body !== null ? JSON.stringify(body) : undefined,
    });

    if (res.status === 401 && retryOnAuth) {
      this.cachedToken = null;
      this.tokenExpiresAt = 0;
      const freshToken = await this.exchangeToken(true);
      const retryRes = await this.fetchImpl(url.toString(), {
        method,
        headers: {
          ...headers,
          Authorization: `Bearer ${freshToken}`,
        },
        body: body !== null ? JSON.stringify(body) : undefined,
      });
      if (!retryRes.ok) {
        const text = await retryRes.text();
        throw new Error(`Agent API ${method} ${path} failed (${retryRes.status}): ${text}`);
      }
      return retryRes.json();
    }

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Agent API ${method} ${path} failed (${res.status}): ${text}`);
    }

    return res.json();
  }
}

function toMcpResponse(data) {
  return {
    content: [
      {
        type: 'text',
        text: JSON.stringify(data, null, 2),
      },
    ],
    structuredContent: data,
  };
}

export function createNikeMcpServer(client = new NikeAgentHttpClient()) {
  const server = new McpServer({
    name: 'nike-agentic-admin-mcp',
    version: '1.0.0',
  });

  server.registerTool(
    'get_catalog',
    {
      title: 'Get Nike Catalog',
      description:
        'List Nike products from the admin catalog with optional filters for category, search query, and active status.',
      inputSchema: {
        category: z.enum(['all', 'running', 'basketball', 'lifestyle', 'training']).optional(),
        search: z.string().optional(),
        activeOnly: z.boolean().optional(),
      },
    },
    async ({ category, search, activeOnly }) => {
      const data = await client.request('/api/agent/catalog', {
        query: {
          category,
          search,
          activeOnly: activeOnly === undefined ? undefined : String(activeOnly),
        },
      });
      return toMcpResponse(data);
    }
  );

  server.registerTool(
    'get_inventory',
    {
      title: 'Get Nike Inventory',
      description:
        'Check inventory levels across Nike products or for a specific SKU, with optional low-stock filtering.',
      inputSchema: {
        sku: z.string().optional(),
        lowStockOnly: z.boolean().optional(),
      },
    },
    async ({ sku, lowStockOnly }) => {
      const data = await client.request('/api/agent/inventory', {
        query: {
          sku,
          lowStockOnly: lowStockOnly === undefined ? undefined : String(lowStockOnly),
        },
      });
      return toMcpResponse(data);
    }
  );

  server.registerTool(
    'update_stock',
    {
      title: 'Update Product Stock',
      description:
        'Update stock for a Nike SKU using either an absolute quantity (stock) or relative change (delta). Optionally updates active status.',
      inputSchema: {
        sku: z.string().min(1),
        stock: z.number().int().min(0).optional(),
        delta: z.number().int().optional(),
        isActive: z.boolean().optional(),
        reason: z.string().max(120).optional(),
      },
    },
    async ({ sku, stock, delta, isActive, reason }) => {
      if (stock === undefined && delta === undefined && isActive === undefined) {
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: 'Provide at least one of stock, delta, or isActive.',
            },
          ],
        };
      }

      const data = await client.request('/api/agent/inventory/update', {
        method: 'POST',
        body: { sku, stock, delta, isActive, reason },
      });
      return toMcpResponse(data);
    }
  );

  server.registerTool(
    'get_sales_report',
    {
      title: 'Get Nike Sales Report',
      description:
        'Retrieve Nike admin sales analytics including total revenue, order count, average order value, category breakdown, and recent orders.',
      inputSchema: {
        days: z.number().int().min(1).max(365).optional(),
        category: z.enum(['all', 'running', 'basketball', 'lifestyle', 'training']).optional(),
      },
    },
    async ({ days, category }) => {
      const data = await client.request('/api/agent/sales-report', {
        query: { days, category },
      });
      return toMcpResponse(data);
    }
  );

  return server;
}

function toWebHeaders(nodeHeaders) {
  const headers = new Headers();
  for (const [key, value] of Object.entries(nodeHeaders)) {
    if (Array.isArray(value)) {
      for (const v of value) headers.append(key, v);
    } else if (value !== undefined) {
      headers.set(key, value);
    }
  }
  return headers;
}

async function readRequestBody(req) {
  if (req.method === 'GET' || req.method === 'HEAD') {
    return undefined;
  }
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(chunk);
  }
  return chunks.length > 0 ? Buffer.concat(chunks) : undefined;
}

export function startHttpServer({
  port = Number(process.env.PORT) || 3001,
  host = '0.0.0.0',
} = {}) {
  const handleMcp = createMcpHandler(() => createNikeMcpServer());

  const server = http.createServer(async (req, res) => {
    try {
      const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

      if (reqUrl.pathname === '/health') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'ok', service: 'nike-agentic-admin-mcp' }));
        return;
      }

      if (reqUrl.pathname === '/mcp') {
        const body = await readRequestBody(req);
        const webReq = new Request(reqUrl.toString(), {
          method: req.method,
          headers: toWebHeaders(req.headers),
          body,
        });
        const webRes = await handleMcp(webReq);
        const resHeaders = {};
        webRes.headers.forEach((value, key) => {
          resHeaders[key] = value;
        });
        res.writeHead(webRes.status, resHeaders);
        if (webRes.body) {
          for await (const chunk of webRes.body) {
            res.write(chunk);
          }
        }
        res.end();
        return;
      }

      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Not found' }));
    } catch (err) {
      console.error('[nike-mcp-v2] HTTP error:', err);
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
      }
      res.end(JSON.stringify({ error: err.message || 'Internal Server Error' }));
    }
  });

  server.listen(port, host, () => {
    console.log(`[nike-mcp-v2] HTTP server listening on http://${host}:${port}/mcp`);
  });

  return server;
}

if (process.argv[1] && process.argv[1].endsWith('index.js')) {
  if (process.argv.includes('--stdio')) {
    serveStdio(() => createNikeMcpServer(), {
      onerror: (err) => {
        console.error('[nike-mcp-v2] stdio error:', err);
      },
    });
  } else {
    startHttpServer();
  }
}
