import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from '../src/index.js';
import { prisma } from '../src/db/prisma.js';

let server;
let baseUrl;

test.before(async () => {
  const app = createApp();
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

test.after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  await prisma.$disconnect();
});

async function api(path, { method = 'GET', token, headers = {}, body } = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

test('End-to-end: Human Login, Dual-Layer RBAC, CRUD, Bulk Smart Upsert', async () => {
  // 1. Login all 3 personas
  const adminLogin = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'admin@nike-admin.com', password: 'nike-admin-demo-password' },
  });
  assert.equal(adminLogin.status, 200);
  const adminToken = adminLogin.data.token;

  const managerLogin = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'manager@nike-admin.com', password: 'nike-manager-demo-password' },
  });
  assert.equal(managerLogin.status, 200);
  const managerToken = managerLogin.data.token;

  const analystLogin = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'analyst@nike-admin.com', password: 'nike-analyst-demo-password' },
  });
  assert.equal(analystLogin.status, 200);
  const analystToken = analystLogin.data.token;

  // 2. Seeded inventory & sales check
  const invRes = await api('/api/products', { token: analystToken });
  assert.equal(invRes.status, 200);
  assert.ok(invRes.data.products.length >= 20);

  const salesRes = await api('/api/sales', { token: analystToken });
  assert.equal(salesRes.status, 200);
  assert.ok(salesRes.data.sales.length >= 30);

  // 3. Analyst RBAC enforcement (403 on write/bulk/delete/agent-keys)
  const analystCreate = await api('/api/products', {
    method: 'POST',
    token: analystToken,
    body: { sku: 'NK-999', name: 'Blocked', category: 'Footwear', price: 100, stock: 5 },
  });
  assert.equal(analystCreate.status, 403);

  const analystBulk = await api('/api/products/bulk', {
    method: 'POST',
    token: analystToken,
    body: { rows: [] },
  });
  assert.equal(analystBulk.status, 403);

  const analystKeys = await api('/api/agent/keys', {
    method: 'POST',
    token: analystToken,
    body: { name: 'Blocked Key', role: 'agent_readonly' },
  });
  assert.equal(analystKeys.status, 403);

  // 4. Manager can create & update, blocked (403) on delete
  const mgrCreate = await api('/api/products', {
    method: 'POST',
    token: managerToken,
    body: { sku: 'NK-997', name: 'Nike Test Runner', category: 'Footwear', price: 145, stock: 12 },
  });
  assert.equal(mgrCreate.status, 201);
  const createdId = mgrCreate.data.product.id;

  const mgrDelete = await api(`/api/products/${createdId}`, {
    method: 'DELETE',
    token: managerToken,
  });
  assert.equal(mgrDelete.status, 403);

  // 5. Smart Upsert bulk test (create then update), then Admin cleanup
  const bulk1 = await api('/api/products/bulk', {
    method: 'POST',
    token: managerToken,
    body: {
      rows: [{ sku: 'NK-998', name: 'Nike Bulk Test', category: 'Apparel', price: 70, stock: 20 }],
    },
  });
  assert.equal(bulk1.status, 200);
  assert.equal(bulk1.data.created, 1);

  const bulk2 = await api('/api/products/bulk', {
    method: 'POST',
    token: managerToken,
    body: {
      rows: [{ sku: 'NK-998', name: 'Nike Bulk Test Updated', category: 'Apparel', price: 75, stock: 30 }],
    },
  });
  assert.equal(bulk2.status, 200);
  assert.equal(bulk2.data.updated, 1);

  // Cleanup test SKUs as Admin
  assert.equal((await api(`/api/products/${createdId}`, { method: 'DELETE', token: adminToken })).status, 200);
  assert.equal((await api('/api/products/NK-998', { method: 'DELETE', token: adminToken })).status, 200);
});

test('End-to-end: AI Command Bar RBAC, Confirmation Flow, Export & Grounded Dashboard', async () => {
  const adminToken = (
    await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'admin@nike-admin.com', password: 'nike-admin-demo-password' },
    })
  ).data.token;

  const analystToken = (
    await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'analyst@nike-admin.com', password: 'nike-analyst-demo-password' },
    })
  ).data.token;

  // 1. Analyst delete prompt -> 403 FORBIDDEN
  const analystDeletePrompt = await api('/api/ai/command', {
    method: 'POST',
    token: analystToken,
    body: { prompt: 'Delete SKU NK-019' },
  });
  assert.equal(analystDeletePrompt.status, 403);
  assert.equal(analystDeletePrompt.data.status, 'FORBIDDEN');

  // 2. Analyst export prompt -> 200 EXPORT_FILE
  const analystExport = await api('/api/ai/command', {
    method: 'POST',
    token: analystToken,
    body: { prompt: 'Export low stock items to CSV' },
  });
  assert.equal(analystExport.status, 200);
  assert.equal(analystExport.data.action, 'EXPORT_FILE');

  // 3. Analyst dashboard prompt -> 200 RENDER_DASHBOARD with grounded analytics
  const dashRes = await api('/api/ai/command', {
    method: 'POST',
    token: analystToken,
    body: { prompt: 'Generate a dashboard showing revenue by category and top 5 low-stock products' },
  });
  assert.equal(dashRes.status, 200);
  assert.equal(dashRes.data.action, 'RENDER_DASHBOARD');
  assert.ok(dashRes.data.dashboard.kpis.length >= 4);
  assert.ok(dashRes.data.dashboard.charts.length >= 2);
  console.log('AI dashboard provider:', dashRes.data.provider);

  // 4. Admin write prompt -> CONFIRMATION_REQUIRED, then cancel (Option B safety)
  const adminWrite = await api('/api/ai/command', {
    method: 'POST',
    token: adminToken,
    body: { prompt: 'Add 40 units to Air Force 1' },
  });
  assert.equal(adminWrite.status, 200);
  assert.equal(adminWrite.data.status, 'CONFIRMATION_REQUIRED');
  assert.ok(adminWrite.data.confirmationId);

  const cancelRes = await api('/api/ai/cancel', {
    method: 'POST',
    token: adminToken,
    body: { confirmationId: adminWrite.data.confirmationId },
  });
  assert.equal(cancelRes.status, 200);
  assert.equal(cancelRes.data.status, 'CANCELLED');
});

test('End-to-end: Strict Agent Token Exchange & RBAC Scope Enforcement', async () => {
  const roKey = 'nk_agent_ro_demo_3c8e1d5a7b9f4206';
  const mgrKey = 'nk_agent_mgr_demo_9f4b2a1c8e7d6031';

  // Raw x-api-key without Bearer JWT rejected (Option B)
  const rawReject = await api('/api/agent/catalog', {
    headers: { 'x-api-key': mgrKey },
  });
  assert.equal(rawReject.status, 401);

  // Exchange readonly key -> Bearer JWT
  const roLogin = await api('/api/agent/login', {
    method: 'POST',
    body: { apiKey: roKey },
  });
  assert.equal(roLogin.status, 200);
  const roToken = roLogin.data.token;

  // Read endpoints succeed
  assert.equal((await api('/api/agent/catalog', { token: roToken })).status, 200);
  assert.equal((await api('/api/agent/inventory?lowStock=true', { token: roToken })).status, 200);
  assert.equal((await api('/api/agent/sales', { token: roToken })).status, 200);

  // Readonly update -> 403 Forbidden
  const roUpdate = await api('/api/agent/inventory/update', {
    method: 'POST',
    token: roToken,
    body: { sku: 'NK-001', deltaOrAbsolute: 5, mode: 'delta' },
  });
  assert.equal(roUpdate.status, 403);
  assert.match(roUpdate.data.message, /Insufficient agent scope/);

  // Exchange manager key -> Bearer JWT -> update + revert
  const mgrLogin = await api('/api/agent/login', {
    method: 'POST',
    body: { apiKey: mgrKey },
  });
  assert.equal(mgrLogin.status, 200);
  const mgrToken = mgrLogin.data.token;

  const up = await api('/api/agent/inventory/update', {
    method: 'POST',
    token: mgrToken,
    body: { sku: 'NK-001', deltaOrAbsolute: 5, mode: 'delta' },
  });
  assert.equal(up.status, 200);
  assert.equal(up.data.product.stock, up.data.previousStock + 5);

  const revert = await api('/api/agent/inventory/update', {
    method: 'POST',
    token: mgrToken,
    body: { sku: 'NK-001', deltaOrAbsolute: -5, mode: 'delta' },
  });
  assert.equal(revert.status, 200);
  assert.equal(revert.data.product.stock, up.data.previousStock);
});
