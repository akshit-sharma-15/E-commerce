import http from 'node:http';
import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import * as z from 'zod';

const BASE_URL = (process.env.NIKE_ADMIN_URL || 'http://localhost:4000').replace(/\/+$/, '');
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
      throw new Error('NIKE_AGENT_API_KEY environment variable is not configured.');
    }
    if (!forceRefresh && this.cachedToken && Date.now() < this.tokenExpiresAt - 60_000) {
      return this.cachedToken;
    }

    const res = await this.fetchImpl(`${this.baseUrl}/api/agent/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiKey: this.apiKey }),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.token) {
      throw new Error(
        `Agent token exchange failed (${res.status}): ${data.message || data.error || res.statusText}`
      );
    }

    this.cachedToken = data.token;
    const ttlMs = (Number(data.expiresIn) || 3600) * 1000;
    this.tokenExpiresAt = Date.now() + ttlMs;
    return this.cachedToken;
  }

  async request(path, { method = 'GET', query = null, body = null } = {}) {
    let token = await this.exchangeToken(false);

    const url = new URL(`${this.baseUrl}${path}`);
    if (query) {
      for (const [key, value] of Object.entries(query)) {
        if (value !== undefined && value !== null && value !== '') {
          url.searchParams.set(key, String(value));
        }
      }
    }

    const buildHeaders = (bearer) => ({
      'Content-Type': 'application/json',
      Authorization: `Bearer ${bearer}`,
    });

    let res = await this.fetchImpl(url.toString(), {
      method,
      headers: buildHeaders(token),
      body: body !== null ? JSON.stringify(body) : undefined,
    });

    if (res.status === 401) {
      token = await this.exchangeToken(true);
      res = await this.fetchImpl(url.toString(), {
        method,
        headers: buildHeaders(token),
        body: body !== null ? JSON.stringify(body) : undefined,
      });
    }

    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data };
  }
}

function toMcpResponse(result) {
  if (!result.ok) {
    return {
      isError: true,
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              httpStatus: result.status,
              error: result.data?.error || 'Request failed',
              message: result.data?.message || 'Backend rejected request',
              agentRole: result.data?.agentRole,
            },
            null,
            2
          ),
        },
      ],
    };
  }

  return {
    content: [
      {
        type: 'text',
        text: JSON.stringify(result.data, null, 2),
      },
    ],
  };
}

export function createNikeMcpServer(client = new NikeAgentHttpClient()) {
  const server = new McpServer(
    {
      name: 'nike-agentic-admin-mcp',
      version: '2.0.0',
    },
    {
      capabilities: {
        tools: {},
      },
    }
  );

  server.registerTool(
    'get_catalog',
    {
      title: 'Get Nike Product Catalog',
      description: 'Fetch the Nike product catalog (SKUs, names, categories, prices, statuses).',
      inputSchema: z.object({
        category: z
          .enum(['Footwear', 'Apparel', 'Accessories'])
          .optional()
          .describe('Optional product category filter'),
        search: z.string().optional().describe('Optional SKU or product name search query'),
      }),
    },
    async ({ category, search }) => {
      try {
        const result = await client.request('/api/agent/catalog', {
          query: { category, search },
        });
        return toMcpResponse(result);
      } catch (err) {
        return { isError: true, content: [{ type: 'text', text: err.message }] };
      }
    }
  );

  server.registerTool(
    'get_inventory',
    {
      title: 'Get Nike Inventory Levels',
      description: 'Inspect live stock quantities, low-stock thresholds, and low-stock flags.',
      inputSchema: z.object({
        lowStock: z.boolean().optional().describe('Set true to return only low-stock SKUs'),
        category: z.enum(['Footwear', 'Apparel', 'Accessories']).optional(),
        search: z.string().optional().describe('Optional SKU or product name filter'),
      }),
    },
    async ({ lowStock, category, search }) => {
      try {
        const result = await client.request('/api/agent/inventory', {
          query: {
            lowStock: lowStock === undefined ? undefined : String(lowStock),
            category,
            search,
          },
        });
        return toMcpResponse(result);
      } catch (err) {
        return { isError: true, content: [{ type: 'text', text: err.message }] };
      }
    }
  );

  server.registerTool(
    'update_stock',
    {
      title: 'Update SKU Stock',
      description:
        'Update inventory stock for a SKU (requires agent_manager scope; returns 403 error for agent_readonly).',
      inputSchema: z.object({
        sku: z.string().min(1).describe('Product SKU, e.g. NK-001 or NIKE-002'),
        deltaOrAbsolute: z.number().int().describe('Stock delta (+40 / -5) or absolute count'),
        mode: z.enum(['delta', 'absolute']).default('delta').describe('Adjustment mode'),
      }),
    },
    async ({ sku, deltaOrAbsolute, mode }) => {
      try {
        const result = await client.request('/api/agent/inventory/update', {
          method: 'POST',
          body: { sku, deltaOrAbsolute, mode },
        });
        return toMcpResponse(result);
      } catch (err) {
        return { isError: true, content: [{ type: 'text', text: err.message }] };
      }
    }
  );

  server.registerTool(
    'get_sales_report',
    {
      title: 'Get Nike Sales Report',
      description: 'Fetch aggregated sales revenue, category/channel breakdown, and recent orders.',
      inputSchema: z.object({
        channel: z.enum(['D2C_WEB', 'NIKE_APP', 'WHOLESALE']).optional(),
        limit: z.number().int().min(1).max(100).optional(),
      }),
    },
    async ({ channel, limit }) => {
      try {
        const result = await client.request('/api/agent/sales', {
          query: { channel, limit },
        });
        return toMcpResponse(result);
      } catch (err) {
        return { isError: true, content: [{ type: 'text', text: err.message }] };
      }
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
  const mcpHandler = createMcpHandler(() => createNikeMcpServer());

  const server = http.createServer(async (req, res) => {
    try {
      const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

      if (reqUrl.pathname === '/' || reqUrl.pathname === '/health') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            status: 'ok',
            service: 'nike-agentic-admin-mcp',
            transport: 'streamable-http',
            endpoints: { health: '/health', mcp: '/mcp' },
          })
        );
        return;
      }

      if (reqUrl.pathname === '/mcp') {
        const body = await readRequestBody(req);
        const webReq = new Request(reqUrl.toString(), {
          method: req.method,
          headers: toWebHeaders(req.headers),
          body,
        });
        const webRes = await mcpHandler.fetch(webReq);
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
