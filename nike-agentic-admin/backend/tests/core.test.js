import test from 'node:test';
import assert from 'node:assert/strict';
import { hasPermission, PERMISSIONS, AI_TOOL_PERMISSION } from '../src/utils/rbac.js';
import {
  signHumanJwt,
  signAgentJwt,
  verifyHumanJwt,
  requirePermission,
  verifyAgentJwt,
  requireAgentScope,
} from '../src/middleware/auth.js';
import { parseFallbackIntent, buildGroundedDashboardConfig } from '../src/services/geminiService.js';
import { isTransientPrismaError } from '../src/db/prisma.js';

function createMockRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

test('RBAC permission matrix matches PRD', () => {
  assert.equal(hasPermission('ADMIN', PERMISSIONS.DELETE_PRODUCT), true);
  assert.equal(hasPermission('ADMIN', PERMISSIONS.MANAGE_AGENT_KEYS), true);

  assert.equal(hasPermission('MANAGER', PERMISSIONS.CREATE_PRODUCT), true);
  assert.equal(hasPermission('MANAGER', PERMISSIONS.BULK_UPLOAD), true);
  assert.equal(hasPermission('MANAGER', PERMISSIONS.DELETE_PRODUCT), false);
  assert.equal(hasPermission('MANAGER', PERMISSIONS.MANAGE_AGENT_KEYS), false);

  assert.equal(hasPermission('ANALYST', PERMISSIONS.VIEW_INVENTORY), true);
  assert.equal(hasPermission('ANALYST', PERMISSIONS.EXPORT_DATA), true);
  assert.equal(hasPermission('ANALYST', PERMISSIONS.AI_READ), true);
  assert.equal(hasPermission('ANALYST', PERMISSIONS.AI_WRITE), false);
  assert.equal(hasPermission('ANALYST', PERMISSIONS.BULK_UPLOAD), false);
  assert.equal(hasPermission('ANALYST', PERMISSIONS.DELETE_PRODUCT), false);

  assert.equal(AI_TOOL_PERMISSION.delete_product, PERMISSIONS.AI_DELETE);
  assert.equal(AI_TOOL_PERMISSION.update_product_stock, PERMISSIONS.AI_WRITE);
});

test('Human JWT and requirePermission block unauthorized roles with 403', async () => {
  const analystToken = signHumanJwt({
    id: 'u-analyst',
    email: 'analyst@nike-admin.com',
    name: 'Taylor',
    role: 'ANALYST',
  });

  const req = {
    method: 'DELETE',
    originalUrl: '/api/products/123',
    headers: { authorization: `Bearer ${analystToken}` },
    params: { sku: 'NK-019' },
  };
  const res = createMockRes();
  let nextCalled = false;

  verifyHumanJwt(req, res, () => {
    nextCalled = true;
  });
  assert.equal(nextCalled, true);
  assert.equal(req.user.role, 'ANALYST');

  const guard = requirePermission(PERMISSIONS.DELETE_PRODUCT);
  let guardNext = false;
  await guard(req, res, () => {
    guardNext = true;
  });
  assert.equal(guardNext, false);
  assert.equal(res.statusCode, 403);
  assert.equal(res.body.error, 'Forbidden');
});

test('Strict Agent Token Exchange rejects raw x-api-key and enforces agent_manager scope', async () => {
  // 1. Raw x-api-key without Bearer JWT must fail with 401
  const rawKeyReq = { headers: { 'x-api-key': 'nk_agent_mgr_demo_9f4b2a1c8e7d6031' } };
  const rawKeyRes = createMockRes();
  let next1 = false;
  verifyAgentJwt(rawKeyReq, rawKeyRes, () => {
    next1 = true;
  });
  assert.equal(next1, false);
  assert.equal(rawKeyRes.statusCode, 401);
  assert.match(rawKeyRes.body.message, /\/api\/agent\/login/);

  // 2. agent_readonly Bearer JWT is valid for reads, blocked (403) on agent_manager scope
  const roJwt = signAgentJwt({
    id: 'ak-ro',
    name: 'Read-Only Agent',
    keyPrefix: 'nk_agent_ro_demo',
    role: 'agent_readonly',
  });
  const roReq = {
    method: 'POST',
    originalUrl: '/api/agent/inventory/update',
    headers: { authorization: `Bearer ${roJwt}` },
    body: { sku: 'NK-001', deltaOrAbsolute: 5, mode: 'delta' },
  };
  const roRes = createMockRes();
  let next2 = false;
  verifyAgentJwt(roReq, roRes, () => {
    next2 = true;
  });
  assert.equal(next2, true);

  const scopeGuard = requireAgentScope('agent_manager');
  let next3 = false;
  await scopeGuard(roReq, roRes, () => {
    next3 = true;
  });
  assert.equal(next3, false);
  assert.equal(roRes.statusCode, 403);
  assert.match(roRes.body.message, /Insufficient agent scope/);
});

test('Fallback intent router and grounded dashboard builder work deterministically', () => {
  const sampleProducts = [
    { sku: 'NK-001', name: "Air Force 1 '07", category: 'Footwear', stock: 58, lowStockThreshold: 15 },
    { sku: 'NK-019', name: 'Nike Elemental Backpack (21L)', category: 'Accessories', stock: 7, lowStockThreshold: 15 },
    { sku: 'NIKE-002', name: 'Nike Revolution 7', category: 'Footwear', stock: 40, lowStockThreshold: 10 },
  ];

  const revIntent = parseFallbackIntent('add Nike Revolution 7 2 piece', sampleProducts);
  assert.deepEqual(revIntent, {
    name: 'update_product_stock',
    args: { sku: 'NIKE-002', deltaOrAbsolute: 2, mode: 'delta' },
  });

  assert.equal(
    isTransientPrismaError({ code: 'P1001', message: "Can't reach database server" }),
    true
  );

  const addIntent = parseFallbackIntent('Add 40 units to Air Force 1', sampleProducts);
  assert.deepEqual(addIntent, {
    name: 'update_product_stock',
    args: { sku: 'NK-001', deltaOrAbsolute: 40, mode: 'delta' },
  });

  const delIntent = parseFallbackIntent('Delete SKU NK-019', sampleProducts);
  assert.deepEqual(delIntent, {
    name: 'delete_product',
    args: { sku: 'NK-019' },
  });

  const expIntent = parseFallbackIntent('Export low stock items to CSV', sampleProducts);
  assert.deepEqual(expIntent, {
    name: 'trigger_export',
    args: { dataset: 'inventory', filter: 'low_stock', format: 'csv' },
  });

  const analytics = {
    kpis: {
      totalRevenue: 12500,
      totalUnitsSold: 110,
      totalOrders: 30,
      totalSkus: 20,
      totalUnitsInStock: 600,
      lowStockCount: 6,
      outOfStockCount: 2,
    },
    revenueByCategory: [{ category: 'Footwear', revenue: 8000, units: 60, orders: 18 }],
    revenueByChannel: [{ channel: 'D2C_WEB', revenue: 6000, units: 50, orders: 14 }],
    salesTrend: [{ date: '2026-12-10', revenue: 1500, units: 12 }],
    topProducts: [],
    lowStockItems: [{ sku: 'NK-019', name: 'Nike Elemental Backpack', stock: 7, lowStockThreshold: 15 }],
  };

  const dashboard = buildGroundedDashboardConfig(
    'Generate a dashboard showing revenue by category and top 5 low-stock products',
    analytics
  );
  assert.equal(dashboard.kpis[0].value, '$12,500');
  assert.equal(dashboard.charts[0].data[0].revenue, 8000);
});
