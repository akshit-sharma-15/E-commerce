import express from 'express';
import { verifyHumanJwt, requirePermission } from '../middleware/auth.js';
import { PERMISSIONS } from '../utils/rbac.js';
import {
  listProducts,
  createProduct,
  updateProduct,
  deleteProduct,
  bulkUpsertProducts,
} from '../services/inventoryService.js';
import { recordAudit } from '../services/auditService.js';

const router = express.Router();

router.use(verifyHumanJwt);

router.get('/', requirePermission(PERMISSIONS.VIEW_INVENTORY), async (req, res, next) => {
  try {
    const { search, category, status, lowStockOnly } = req.query;
    const products = await listProducts({
      search: search ? String(search) : '',
      category: category ? String(category) : '',
      status: status ? String(status) : '',
      lowStockOnly: lowStockOnly === 'true',
    });
    return res.json({ products });
  } catch (err) {
    return next(err);
  }
});

router.post('/', requirePermission(PERMISSIONS.CREATE_PRODUCT), async (req, res, next) => {
  try {
    const product = await createProduct(req.body || {});
    await recordAudit({
      actorType: 'HUMAN',
      actorIdentifier: req.user.email,
      action: 'CREATE_PRODUCT',
      targetSku: product.sku,
      status: 'SUCCESS',
      details: `Created ${product.name} (${product.stock} units)`,
    });
    return res.status(201).json({ product });
  } catch (err) {
    return next(err);
  }
});

router.post('/bulk', requirePermission(PERMISSIONS.BULK_UPLOAD), async (req, res, next) => {
  try {
    const { rows } = req.body || {};
    const summary = await bulkUpsertProducts(rows);
    await recordAudit({
      actorType: 'HUMAN',
      actorIdentifier: req.user.email,
      action: 'BULK_UPSERT_PRODUCTS',
      status: 'SUCCESS',
      details: `Created ${summary.created}, updated ${summary.updated}, errors ${summary.errors.length}`,
    });
    return res.json(summary);
  } catch (err) {
    return next(err);
  }
});

router.patch('/:id', requirePermission(PERMISSIONS.UPDATE_PRODUCT), async (req, res, next) => {
  try {
    const product = await updateProduct(req.params.id, req.body || {});
    await recordAudit({
      actorType: 'HUMAN',
      actorIdentifier: req.user.email,
      action: 'UPDATE_PRODUCT',
      targetSku: product.sku,
      status: 'SUCCESS',
      details: `Updated ${product.name} (stock: ${product.stock}, price: $${product.price})`,
    });
    return res.json({ product });
  } catch (err) {
    return next(err);
  }
});

router.delete('/:id', requirePermission(PERMISSIONS.DELETE_PRODUCT), async (req, res, next) => {
  try {
    const deleted = await deleteProduct(req.params.id);
    await recordAudit({
      actorType: 'HUMAN',
      actorIdentifier: req.user.email,
      action: 'DELETE_PRODUCT',
      targetSku: deleted.sku,
      status: 'SUCCESS',
      details: `Deleted ${deleted.name}`,
    });
    return res.json({ deleted });
  } catch (err) {
    return next(err);
  }
});

export default router;
