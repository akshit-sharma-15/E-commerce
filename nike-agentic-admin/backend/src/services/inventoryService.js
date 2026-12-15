import { prisma } from '../db/prisma.js';

const VALID_CATEGORIES = ['Footwear', 'Apparel', 'Accessories'];
const VALID_STATUSES = ['ACTIVE', 'DRAFT', 'OUT_OF_STOCK'];

export class AppError extends Error {
  constructor(statusCode, message, details = null) {
    super(message);
    this.statusCode = statusCode;
    this.details = details;
  }
}

function resolveStatusForStock(stock, requestedStatus, currentStatus = 'ACTIVE') {
  if (requestedStatus === 'DRAFT') return 'DRAFT';
  if (stock === 0) return 'OUT_OF_STOCK';
  if (requestedStatus && VALID_STATUSES.includes(requestedStatus)) {
    return requestedStatus === 'OUT_OF_STOCK' && stock > 0 ? 'ACTIVE' : requestedStatus;
  }
  return currentStatus === 'OUT_OF_STOCK' && stock > 0 ? 'ACTIVE' : currentStatus;
}

export async function listProducts({ search = '', category = '', status = '', lowStockOnly = false } = {}) {
  const where = {};
  if (category && category !== 'ALL' && VALID_CATEGORIES.includes(category)) {
    where.category = category;
  }
  if (status && status !== 'ALL' && VALID_STATUSES.includes(status)) {
    where.status = status;
  }
  if (search && search.trim()) {
    const q = search.trim();
    where.OR = [
      { sku: { contains: q, mode: 'insensitive' } },
      { name: { contains: q, mode: 'insensitive' } },
    ];
  }

  const products = await prisma.product.findMany({
    where,
    orderBy: { sku: 'asc' },
  });

  if (lowStockOnly) {
    return products.filter((p) => p.stock <= p.lowStockThreshold);
  }
  return products;
}

export async function findProductByIdOrSku(idOrSku) {
  const value = String(idOrSku || '').trim();
  if (!value) throw new AppError(400, 'Product identifier is required');

  const product = await prisma.product.findFirst({
    where: {
      OR: [{ id: value }, { sku: { equals: value, mode: 'insensitive' } }],
    },
  });
  if (!product) {
    throw new AppError(404, `Product not found for identifier: ${value}`);
  }
  return product;
}

export async function createProduct(data) {
  const sku = String(data.sku || '').trim().toUpperCase();
  const name = String(data.name || '').trim();
  const category = String(data.category || '').trim();
  const price = Number(data.price);
  const stock = Number.isInteger(Number(data.stock)) ? Number(data.stock) : Number(data.stock);
  const lowStockThreshold = data.lowStockThreshold !== undefined ? Number(data.lowStockThreshold) : 15;

  if (!sku) throw new AppError(400, 'SKU is required');
  if (!name) throw new AppError(400, 'Product name is required');
  if (!VALID_CATEGORIES.includes(category)) {
    throw new AppError(400, `Category must be one of: ${VALID_CATEGORIES.join(', ')}`);
  }
  if (!Number.isFinite(price) || price < 0) {
    throw new AppError(400, 'Price must be a non-negative number');
  }
  if (!Number.isInteger(stock) || stock < 0) {
    throw new AppError(400, 'Stock must be a non-negative integer');
  }
  if (!Number.isInteger(lowStockThreshold) || lowStockThreshold < 0) {
    throw new AppError(400, 'Low stock threshold must be a non-negative integer');
  }

  const existing = await prisma.product.findUnique({ where: { sku } });
  if (existing) {
    throw new AppError(409, `Product with SKU ${sku} already exists`);
  }

  const status = resolveStatusForStock(stock, data.status, 'ACTIVE');
  return prisma.product.create({
    data: { sku, name, category, price, stock, lowStockThreshold, status },
  });
}

export async function updateProduct(idOrSku, data) {
  const existing = await findProductByIdOrSku(idOrSku);
  const nextData = {};

  if (data.name !== undefined) {
    const name = String(data.name).trim();
    if (!name) throw new AppError(400, 'Product name cannot be empty');
    nextData.name = name;
  }
  if (data.category !== undefined) {
    if (!VALID_CATEGORIES.includes(data.category)) {
      throw new AppError(400, `Category must be one of: ${VALID_CATEGORIES.join(', ')}`);
    }
    nextData.category = data.category;
  }
  if (data.price !== undefined) {
    const price = Number(data.price);
    if (!Number.isFinite(price) || price < 0) {
      throw new AppError(400, 'Price must be a non-negative number');
    }
    nextData.price = price;
  }
  if (data.lowStockThreshold !== undefined) {
    const threshold = Number(data.lowStockThreshold);
    if (!Number.isInteger(threshold) || threshold < 0) {
      throw new AppError(400, 'Low stock threshold must be a non-negative integer');
    }
    nextData.lowStockThreshold = threshold;
  }

  const nextStock = data.stock !== undefined ? Number(data.stock) : existing.stock;
  if (!Number.isInteger(nextStock) || nextStock < 0) {
    throw new AppError(400, 'Stock must be a non-negative integer');
  }
  if (data.stock !== undefined) {
    nextData.stock = nextStock;
  }

  nextData.status = resolveStatusForStock(nextStock, data.status, existing.status);

  return prisma.product.update({
    where: { id: existing.id },
    data: nextData,
  });
}

export async function updateProductStock({ sku, deltaOrAbsolute, mode = 'delta' }) {
  const normalizedSku = String(sku || '').trim().toUpperCase();
  if (!normalizedSku) throw new AppError(400, 'SKU is required');

  const value = Number(deltaOrAbsolute);
  if (!Number.isInteger(value)) {
    throw new AppError(400, 'Stock adjustment value must be an integer');
  }
  if (!['delta', 'absolute'].includes(mode)) {
    throw new AppError(400, 'Mode must be "delta" or "absolute"');
  }

  const product = await prisma.product.findFirst({
    where: { sku: { equals: normalizedSku, mode: 'insensitive' } },
  });
  if (!product) {
    throw new AppError(404, `SKU ${normalizedSku} not found`);
  }

  const previousStock = product.stock;
  const nextStock = mode === 'absolute' ? value : previousStock + value;
  if (nextStock < 0) {
    throw new AppError(
      400,
      `Resulting stock cannot be negative (current: ${previousStock}, requested change: ${value})`
    );
  }

  const nextStatus = resolveStatusForStock(nextStock, undefined, product.status);
  const updated = await prisma.product.update({
    where: { id: product.id },
    data: { stock: nextStock, status: nextStatus },
  });

  return { previousStock, updated };
}

export async function deleteProduct(idOrSku) {
  const existing = await findProductByIdOrSku(idOrSku);
  await prisma.product.delete({ where: { id: existing.id } });
  return existing;
}

// Option A: Smart Upsert (sku match)
export async function bulkUpsertProducts(rows) {
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new AppError(400, 'Rows array must contain at least one product row');
  }

  const normalizedRows = [];
  const errors = [];

  rows.forEach((raw, idx) => {
    const rowNum = idx + 1;
    const sku = String(raw.sku || '').trim().toUpperCase();
    const name = String(raw.name || '').trim();
    const category = String(raw.category || '').trim();
    const price = Number(raw.price);
    const stock = Number(raw.stock);
    const lowStockThreshold =
      raw.lowStockThreshold !== undefined && raw.lowStockThreshold !== ''
        ? Number(raw.lowStockThreshold)
        : 15;
    const requestedStatus = raw.status ? String(raw.status).trim().toUpperCase() : undefined;

    if (!sku) {
      errors.push({ row: rowNum, sku: raw.sku || '', message: 'Missing SKU' });
      return;
    }
    if (!name) {
      errors.push({ row: rowNum, sku, message: 'Missing product name' });
      return;
    }
    if (!VALID_CATEGORIES.includes(category)) {
      errors.push({ row: rowNum, sku, message: `Invalid category "${category}"` });
      return;
    }
    if (!Number.isFinite(price) || price < 0) {
      errors.push({ row: rowNum, sku, message: `Invalid price "${raw.price}"` });
      return;
    }
    if (!Number.isInteger(stock) || stock < 0) {
      errors.push({ row: rowNum, sku, message: `Invalid stock "${raw.stock}"` });
      return;
    }
    if (!Number.isInteger(lowStockThreshold) || lowStockThreshold < 0) {
      errors.push({ row: rowNum, sku, message: `Invalid lowStockThreshold "${raw.lowStockThreshold}"` });
      return;
    }

    normalizedRows.push({
      sku,
      name,
      category,
      price,
      stock,
      lowStockThreshold,
      status: resolveStatusForStock(stock, requestedStatus, 'ACTIVE'),
    });
  });

  if (normalizedRows.length === 0) {
    return { created: 0, updated: 0, errors, totalProcessed: rows.length };
  }

  const result = await prisma.$transaction(async (tx) => {
    let created = 0;
    let updated = 0;

    for (const item of normalizedRows) {
      const existing = await tx.product.findUnique({ where: { sku: item.sku } });
      if (existing) {
        await tx.product.update({
          where: { sku: item.sku },
          data: {
            name: item.name,
            category: item.category,
            price: item.price,
            stock: item.stock,
            lowStockThreshold: item.lowStockThreshold,
            status: resolveStatusForStock(item.stock, item.status, existing.status),
          },
        });
        updated += 1;
      } else {
        await tx.product.create({ data: item });
        created += 1;
      }
    }

    return { created, updated };
  });

  return {
    created: result.created,
    updated: result.updated,
    errors,
    totalProcessed: rows.length,
  };
}

export async function listSales({ channel = '', search = '' } = {}) {
  const where = {};
  if (channel && channel !== 'ALL') {
    where.channel = channel;
  }
  if (search && search.trim()) {
    const q = search.trim();
    where.OR = [
      { orderCode: { contains: q, mode: 'insensitive' } },
      { product: { sku: { contains: q, mode: 'insensitive' } } },
      { product: { name: { contains: q, mode: 'insensitive' } } },
    ];
  }

  return prisma.sale.findMany({
    where,
    include: {
      product: {
        select: {
          id: true,
          sku: true,
          name: true,
          category: true,
          price: true,
        },
      },
    },
    orderBy: { soldAt: 'desc' },
  });
}

export async function getAnalyticsSummary() {
  const [products, sales] = await Promise.all([
    prisma.product.findMany({ orderBy: { sku: 'asc' } }),
    prisma.sale.findMany({
      include: { product: { select: { sku: true, name: true, category: true, stock: true } } },
      orderBy: { soldAt: 'asc' },
    }),
  ]);

  let totalRevenue = 0;
  let totalUnitsSold = 0;
  const categoryMap = new Map();
  const channelMap = new Map();
  const trendMap = new Map();
  const productRevenueMap = new Map();

  for (const cat of VALID_CATEGORIES) {
    categoryMap.set(cat, { category: cat, revenue: 0, units: 0, orders: 0 });
  }

  for (const s of sales) {
    totalRevenue += s.totalAmount;
    totalUnitsSold += s.quantity;

    const cat = s.product?.category || 'Footwear';
    const catEntry = categoryMap.get(cat) || { category: cat, revenue: 0, units: 0, orders: 0 };
    catEntry.revenue = Number((catEntry.revenue + s.totalAmount).toFixed(2));
    catEntry.units += s.quantity;
    catEntry.orders += 1;
    categoryMap.set(cat, catEntry);

    const chEntry = channelMap.get(s.channel) || { channel: s.channel, revenue: 0, units: 0, orders: 0 };
    chEntry.revenue = Number((chEntry.revenue + s.totalAmount).toFixed(2));
    chEntry.units += s.quantity;
    chEntry.orders += 1;
    channelMap.set(s.channel, chEntry);

    const dayKey = new Date(s.soldAt).toISOString().slice(0, 10);
    const dayEntry = trendMap.get(dayKey) || { date: dayKey, revenue: 0, units: 0 };
    dayEntry.revenue = Number((dayEntry.revenue + s.totalAmount).toFixed(2));
    dayEntry.units += s.quantity;
    trendMap.set(dayKey, dayEntry);

    const sku = s.product?.sku || s.productId;
    const prodEntry = productRevenueMap.get(sku) || {
      sku,
      name: s.product?.name || sku,
      category: cat,
      revenue: 0,
      unitsSold: 0,
      stock: s.product?.stock ?? 0,
    };
    prodEntry.revenue = Number((prodEntry.revenue + s.totalAmount).toFixed(2));
    prodEntry.unitsSold += s.quantity;
    productRevenueMap.set(sku, prodEntry);
  }

  const lowStockItems = products
    .filter((p) => p.stock <= p.lowStockThreshold)
    .sort((a, b) => a.stock - b.stock)
    .map((p) => ({
      sku: p.sku,
      name: p.name,
      category: p.category,
      stock: p.stock,
      lowStockThreshold: p.lowStockThreshold,
      status: p.status,
    }));

  const totalUnitsInStock = products.reduce((sum, p) => sum + p.stock, 0);
  const outOfStockCount = products.filter((p) => p.stock === 0 || p.status === 'OUT_OF_STOCK').length;

  return {
    kpis: {
      totalRevenue: Number(totalRevenue.toFixed(2)),
      totalUnitsSold,
      totalOrders: sales.length,
      totalSkus: products.length,
      totalUnitsInStock,
      lowStockCount: lowStockItems.length,
      outOfStockCount,
    },
    revenueByCategory: Array.from(categoryMap.values()),
    revenueByChannel: Array.from(channelMap.values()),
    salesTrend: Array.from(trendMap.values()).sort((a, b) => a.date.localeCompare(b.date)),
    topProducts: Array.from(productRevenueMap.values())
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 8),
    lowStockItems,
  };
}
