import crypto from 'node:crypto';
import express from 'express';
import { prisma } from '../db/prisma.js';
import { PERMISSIONS } from '../utils/rbac.js';
import {
  verifyHumanJwt,
  requirePermission,
  signAgentJwt,
  verifyAgentJwt,
  requireAgentScope,
} from '../middleware/auth.js';
import {
  listProducts,
  updateProductStock,
  listSales,
  getAnalyticsSummary,
} from '../services/inventoryService.js';
import { recordAudit } from '../services/auditService.js';

const router = express.Router();

function hashApiKey(rawKey) {
  return crypto.createHash('sha256').update(String(rawKey)).digest('hex');
}

// ---------- Human Admin Key Management & Sandbox Metadata ----------

router.get(
  '/keys',
  verifyHumanJwt,
  requirePermission(PERMISSIONS.VIEW_INVENTORY),
  async (_req, res, next) => {
    try {
      const keys = await prisma.agentKey.findMany({
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          name: true,
          keyPrefix: true,
          demoKey: true,
          role: true,
          isActive: true,
          lastUsedAt: true,
          createdAt: true,
        },
      });
      return res.json({ keys });
    } catch (err) {
      return next(err);
    }
  }
);

router.post(
  '/keys',
  verifyHumanJwt,
  requirePermission(PERMISSIONS.MANAGE_AGENT_KEYS),
  async (req, res, next) => {
    try {
      const { name, role } = req.body || {};
      if (!name || !['agent_readonly', 'agent_manager'].includes(role)) {
        return res.status(400).json({
          error: 'Valid name and role (agent_readonly | agent_manager) are required',
        });
      }
      const prefix = role === 'agent_manager' ? 'nk_agent_mgr_' : 'nk_agent_ro_';
      const rawKey = `${prefix}${crypto.randomBytes(12).toString('hex')}`;
      const keyHash = hashApiKey(rawKey);
      const key = await prisma.agentKey.create({
        data: {
          name: String(name).trim(),
          keyPrefix: rawKey.slice(0, 16),
          keyHash,
          demoKey: null,
          role,
          isActive: true,
        },
      });

      await recordAudit({
        actorType: 'HUMAN',
        actorIdentifier: req.user.email,
        action: 'CREATE_AGENT_KEY',
        status: 'SUCCESS',
        details: `Created ${role} key (${key.keyPrefix}...)`,
      });

      return res.status(201).json({
        key: {
          id: key.id,
          name: key.name,
          keyPrefix: key.keyPrefix,
          role: key.role,
          isActive: key.isActive,
          createdAt: key.createdAt,
        },
        plaintextKey: rawKey,
      });
    } catch (err) {
      return next(err);
    }
  }
);

router.patch(
  '/keys/:id',
  verifyHumanJwt,
  requirePermission(PERMISSIONS.MANAGE_AGENT_KEYS),
  async (req, res, next) => {
    try {
      const { isActive } = req.body || {};
      const updated = await prisma.agentKey.update({
        where: { id: req.params.id },
        data: { isActive: Boolean(isActive) },
        select: {
          id: true,
          name: true,
          keyPrefix: true,
          role: true,
          isActive: true,
          lastUsedAt: true,
        },
      });
      await recordAudit({
        actorType: 'HUMAN',
        actorIdentifier: req.user.email,
        action: updated.isActive ? 'ENABLE_AGENT_KEY' : 'REVOKE_AGENT_KEY',
        status: 'SUCCESS',
        details: `${updated.name} (${updated.keyPrefix})`,
      });
      return res.json({ key: updated });
    } catch (err) {
      return next(err);
    }
  }
);

// ---------- Option B: Strict Token Exchange Only ----------

router.post('/login', async (req, res, next) => {
  try {
    const rawKey = req.body?.apiKey || req.headers['x-api-key'];
    if (!rawKey) {
      return res.status(400).json({
        error: 'Bad Request',
        message: 'Provide { "apiKey": "..." } in body or x-api-key header to exchange for an Agent JWT.',
      });
    }

    const keyHash = hashApiKey(String(rawKey).trim());
    const agentKey = await prisma.agentKey.findUnique({ where: { keyHash } });

    if (!agentKey || !agentKey.isActive) {
      await recordAudit({
        actorType: 'AGENT',
        actorIdentifier: String(rawKey).slice(0, 12),
        action: 'AGENT_LOGIN',
        status: 'DENIED',
        details: 'Invalid or inactive Agent API key',
      });
      return res.status(401).json({ error: 'Invalid or inactive Agent API key' });
    }

    await prisma.agentKey.update({
      where: { id: agentKey.id },
      data: { lastUsedAt: new Date() },
    });

    const token = signAgentJwt(agentKey);
    await recordAudit({
      actorType: 'AGENT',
      actorIdentifier: agentKey.name,
      action: 'AGENT_TOKEN_EXCHANGE',
      status: 'SUCCESS',
      details: `Issued Bearer JWT with scope ${agentKey.role}`,
    });

    return res.json({
      token,
      tokenType: 'Bearer',
      expiresIn: 3600,
      agent: {
        id: agentKey.id,
        name: agentKey.name,
        keyPrefix: agentKey.keyPrefix,
        role: agentKey.role,
      },
    });
  } catch (err) {
    return next(err);
  }
});

// ---------- Agent Serving Endpoints (Bearer JWT Required) ----------

router.get('/catalog', verifyAgentJwt, async (req, res, next) => {
  try {
    const { category, search } = req.query;
    const products = await listProducts({
      category: category ? String(category) : '',
      search: search ? String(search) : '',
    });
    return res.json({
      agentRole: req.agent.role,
      count: products.length,
      catalog: products.map((p) => ({
        sku: p.sku,
        name: p.name,
        category: p.category,
        price: p.price,
        status: p.status,
      })),
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/inventory', verifyAgentJwt, async (req, res, next) => {
  try {
    const { lowStock, category, search } = req.query;
    const products = await listProducts({
      category: category ? String(category) : '',
      search: search ? String(search) : '',
      lowStockOnly: lowStock === 'true',
    });
    const lowStockCount = products.filter((p) => p.stock <= p.lowStockThreshold).length;
    return res.json({
      agentRole: req.agent.role,
      count: products.length,
      lowStockCount,
      inventory: products.map((p) => ({
        sku: p.sku,
        name: p.name,
        category: p.category,
        price: p.price,
        stock: p.stock,
        lowStockThreshold: p.lowStockThreshold,
        isLowStock: p.stock <= p.lowStockThreshold,
        status: p.status,
        updatedAt: p.updatedAt,
      })),
    });
  } catch (err) {
    return next(err);
  }
});

router.post(
  '/inventory/update',
  verifyAgentJwt,
  requireAgentScope('agent_manager'),
  async (req, res, next) => {
    try {
      const body = req.body || {};
      const sku = body.sku;
      let mode = body.mode || 'delta';
      let deltaOrAbsolute = body.deltaOrAbsolute;

      if (deltaOrAbsolute === undefined && body.stock !== undefined) {
        mode = 'absolute';
        deltaOrAbsolute = body.stock;
      } else if (deltaOrAbsolute === undefined && body.delta !== undefined) {
        mode = 'delta';
        deltaOrAbsolute = body.delta;
      }

      const { previousStock, updated } = await updateProductStock({
        sku,
        deltaOrAbsolute,
        mode,
      });

      await recordAudit({
        actorType: 'AGENT',
        actorIdentifier: req.agent.name || req.agent.keyPrefix,
        action: 'AGENT_UPDATE_STOCK',
        targetSku: updated.sku,
        status: 'SUCCESS',
        details: `${mode} (${deltaOrAbsolute}): ${previousStock} -> ${updated.stock}`,
      });

      return res.json({
        status: 'UPDATED',
        agentRole: req.agent.role,
        previousStock,
        product: updated,
      });
    } catch (err) {
      return next(err);
    }
  }
);

router.get('/sales', verifyAgentJwt, async (req, res, next) => {
  try {
    const { channel, limit } = req.query;
    const [sales, analytics] = await Promise.all([
      listSales({ channel: channel ? String(channel) : '' }),
      getAnalyticsSummary(),
    ]);
    const take = Math.min(Math.max(Number(limit) || 20, 1), 100);
    return res.json({
      agentRole: req.agent.role,
      summary: {
        totalRevenue: analytics.kpis.totalRevenue,
        totalUnitsSold: analytics.kpis.totalUnitsSold,
        totalOrders: analytics.kpis.totalOrders,
        revenueByCategory: analytics.revenueByCategory,
        revenueByChannel: analytics.revenueByChannel,
      },
      sales: sales.slice(0, take).map((s) => ({
        orderCode: s.orderCode,
        sku: s.product.sku,
        productName: s.product.name,
        category: s.product.category,
        quantity: s.quantity,
        totalAmount: s.totalAmount,
        channel: s.channel,
        soldAt: s.soldAt,
      })),
    });
  } catch (err) {
    return next(err);
  }
});

export default router;
