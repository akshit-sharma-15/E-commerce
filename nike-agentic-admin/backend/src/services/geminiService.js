import crypto from 'node:crypto';
import { GoogleGenAI, Type } from '@google/genai';
import { env } from '../config/env.js';
import { AI_TOOL_PERMISSION, hasPermission } from '../utils/rbac.js';
import {
  listProducts,
  createProduct,
  updateProductStock,
  deleteProduct,
  getAnalyticsSummary,
  AppError,
} from './inventoryService.js';
import { recordAudit } from './auditService.js';

const pendingConfirmations = new Map();
const CONFIRMATION_TTL_MS = 10 * 60 * 1000;

function cleanupExpiredConfirmations() {
  const now = Date.now();
  for (const [id, entry] of pendingConfirmations.entries()) {
    if (entry.expiresAt < now) {
      pendingConfirmations.delete(id);
    }
  }
}

const FUNCTION_DECLARATIONS = [
  {
    name: 'update_product_stock',
    description: 'Update inventory stock for an existing Nike SKU either by relative delta (+40 or -10) or absolute stock count.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        sku: { type: Type.STRING, description: 'Product SKU code, e.g. NK-001' },
        deltaOrAbsolute: { type: Type.INTEGER, description: 'Integer delta or absolute stock level' },
        mode: { type: Type.STRING, description: 'delta or absolute' },
      },
      required: ['sku', 'deltaOrAbsolute', 'mode'],
    },
  },
  {
    name: 'create_product',
    description: 'Create a new Nike product SKU in the inventory database.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        sku: { type: Type.STRING, description: 'Unique SKU code, e.g. NK-025' },
        name: { type: Type.STRING, description: 'Product display name' },
        category: { type: Type.STRING, description: 'Footwear, Apparel, or Accessories' },
        price: { type: Type.NUMBER, description: 'Unit price in USD' },
        stock: { type: Type.INTEGER, description: 'Initial stock quantity' },
      },
      required: ['sku', 'name', 'category', 'price', 'stock'],
    },
  },
  {
    name: 'delete_product',
    description: 'Permanently delete a Nike product SKU from inventory.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        sku: { type: Type.STRING, description: 'Product SKU to delete, e.g. NK-019' },
      },
      required: ['sku'],
    },
  },
  {
    name: 'trigger_export',
    description: 'Export inventory or sales records as a CSV or XLSX spreadsheet download.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        dataset: { type: Type.STRING, description: 'inventory or sales' },
        filter: { type: Type.STRING, description: 'all or low_stock' },
        format: { type: Type.STRING, description: 'csv or xlsx' },
      },
      required: ['dataset', 'filter', 'format'],
    },
  },
  {
    name: 'open_upload_modal',
    description: 'Open the bulk CSV/XLSX inventory upload dropzone modal.',
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
  {
    name: 'render_dashboard',
    description: 'Generate a dynamic analytics dashboard with KPI cards and Recharts visualizations.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING, description: 'Dashboard title' },
        focus: { type: Type.STRING, description: 'Focus summary (e.g. category revenue, low stock, sales trend)' },
      },
      required: ['title'],
    },
  },
];

function matchProductFromPrompt(prompt, products) {
  const upperPrompt = prompt.toUpperCase();
  // Match any existing SKU directly from the live catalog first (supports NK-001, NIKE-002, etc.)
  const directSkuProduct = products.find((p) => {
    const skuUpper = p.sku.toUpperCase();
    return new RegExp(`\\b${skuUpper.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(upperPrompt);
  });
  if (directSkuProduct) {
    return { sku: directSkuProduct.sku, product: directSkuProduct };
  }

  const skuMatch = upperPrompt.match(/\b(?:NK|NIKE)-[A-Z0-9]+\b/);
  if (skuMatch) {
    const bySku = products.find((p) => p.sku.toUpperCase() === skuMatch[0]);
    if (bySku) return { sku: bySku.sku, product: bySku };
    return { sku: skuMatch[0], product: null };
  }

  const lower = prompt.toLowerCase();
  let best = null;
  let bestScore = 0;
  for (const p of products) {
    const nameLower = p.name.toLowerCase();
    if (lower.includes(nameLower)) {
      return { sku: p.sku, product: p };
    }
    const tokens = nameLower.split(/[\s']+/).filter((t) => t.length >= 3 && t !== 'nike');
    let score = 0;
    for (const token of tokens) {
      if (lower.includes(token)) score += 1;
    }
    if (score > bestScore) {
      bestScore = score;
      best = p;
    }
  }
  return bestScore > 0 ? { sku: best.sku, product: best } : { sku: null, product: null };
}

export function parseFallbackIntent(prompt, products) {
  const text = String(prompt || '').trim();
  const lower = text.toLowerCase();

  // 1. Export intent
  if (/\b(export|download)\b/.test(lower)) {
    const dataset = /\bsales|orders|revenue\b/.test(lower) ? 'sales' : 'inventory';
    const filter = /\blow[\s_-]?stock\b/.test(lower) ? 'low_stock' : 'all';
    const format = /\b(xlsx|excel)\b/.test(lower) ? 'xlsx' : 'csv';
    return {
      name: 'trigger_export',
      args: { dataset, filter, format },
    };
  }

  // 2. Upload modal intent
  if (/\b(upload|import)\b/.test(lower) && /\b(csv|xlsx|excel|inventory|spreadsheet|file)\b/.test(lower)) {
    return { name: 'open_upload_modal', args: {} };
  }

  // 3. Delete intent
  if (/\b(delete|remove)\b/.test(lower)) {
    const matched = matchProductFromPrompt(text, products);
    if (matched.sku) {
      return { name: 'delete_product', args: { sku: matched.sku } };
    }
  }

  // 4. Create product intent
  if (/\b(create|new product)\b/.test(lower)) {
    const skuMatch = text.toUpperCase().match(/\bNK-\d{3,4}\b/);
    const sku = skuMatch ? skuMatch[0] : `NK-${Math.floor(100 + Math.random() * 899)}`;
    const category = /apparel/i.test(text)
      ? 'Apparel'
      : /accessor/i.test(text)
      ? 'Accessories'
      : 'Footwear';
    const priceMatch = text.match(/(?:price|\$)\s*(\d+(?:\.\d+)?)/i);
    const stockMatch = text.match(/(?:stock|units|qty)\s*(\d+)/i);
    const nameMatch = text.match(/(?:named?|called)\s+"([^"]+)"/i);
    return {
      name: 'create_product',
      args: {
        sku,
        name: nameMatch ? nameMatch[1] : `Nike Custom ${sku}`,
        category,
        price: priceMatch ? Number(priceMatch[1]) : 120,
        stock: stockMatch ? Number(stockMatch[1]) : 25,
      },
    };
  }

  // 5. Stock update intent
  if (/\b(add|increase|restock|subtract|reduce|remove|set|update)\b/.test(lower)) {
    const matched = matchProductFromPrompt(text, products);
    // Strip matched product name and SKU before extracting the quantity so numbers in names (e.g. "Revolution 7") are not mistaken for quantity
    let stripped = text;
    if (matched.product?.name) {
      stripped = stripped.replace(
        new RegExp(matched.product.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'ig'),
        ' '
      );
    }
    if (matched.sku) {
      stripped = stripped.replace(
        new RegExp(matched.sku.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'ig'),
        ' '
      );
    }
    const numMatch = stripped.match(/\b(\d+)\b(?:\s*(?:units?|pieces?|pcs?))?/i);
    if (matched.sku && numMatch) {
      const qty = Number(numMatch[1]);
      if (/\b(set|to)\b/.test(lower) && !/\b(add|increase|restock|reduce|subtract)\b/.test(lower)) {
        return {
          name: 'update_product_stock',
          args: { sku: matched.sku, deltaOrAbsolute: qty, mode: 'absolute' },
        };
      }
      const isNegative = /\b(subtract|reduce|decrease|remove|deduct)\b/.test(lower);
      return {
        name: 'update_product_stock',
        args: {
          sku: matched.sku,
          deltaOrAbsolute: isNegative ? -qty : qty,
          mode: 'delta',
        },
      };
    }
  }

  // 6. Dashboard / analytics intent
  if (/\b(dashboard|chart|graph|report|analytics|revenue|low[- ]stock|trend|summary|top)\b/.test(lower)) {
    return {
      name: 'render_dashboard',
      args: {
        title: 'Nike Operations Intelligence',
        focus: text,
      },
    };
  }

  return null;
}

export function buildGroundedDashboardConfig(prompt, analytics, llmLayout = null) {
  const lower = String(prompt || '').toLowerCase();

  const defaultKpis = [
    { label: 'Total Revenue', value: `$${analytics.kpis.totalRevenue.toLocaleString()}`, subtext: `${analytics.kpis.totalOrders} orders` },
    { label: 'Units Sold', value: `${analytics.kpis.totalUnitsSold.toLocaleString()}`, subtext: 'Across D2C & Wholesale' },
    { label: 'Active SKUs', value: `${analytics.kpis.totalSkus}`, subtext: `${analytics.kpis.totalUnitsInStock.toLocaleString()} units on hand` },
    { label: 'Low Stock Alerts', value: `${analytics.kpis.lowStockCount}`, subtext: `${analytics.kpis.outOfStockCount} out of stock` },
  ];

  const wantsLowStock = /low[\s_-]?stock|threshold|restock/.test(lower);
  const wantsChannel = /channel|wholesale|app|web/.test(lower);
  const wantsTrend = /trend|daily|time|line/.test(lower);

  const charts = [];

  if (llmLayout?.charts && Array.isArray(llmLayout.charts) && llmLayout.charts.length > 0) {
    const datasetDefaults = {
      revenueByCategory: { xKey: 'category', yKey: 'revenue' },
      revenueByChannel: { xKey: 'channel', yKey: 'revenue' },
      salesTrend: { xKey: 'date', yKey: 'revenue' },
      topProducts: { xKey: 'name', yKey: 'revenue' },
      lowStockItems: { xKey: 'name', yKey: 'stock' },
    };
    for (const c of llmLayout.charts) {
      const data = analytics[c.datasetKey];
      const defaults = datasetDefaults[c.datasetKey];
      if (Array.isArray(data) && defaults) {
        const sample = data[0] || {};
        const xKey = c.xKey && c.xKey in sample ? c.xKey : defaults.xKey;
        const yKey = c.yKey && c.yKey in sample ? c.yKey : defaults.yKey;
        charts.push({
          id: c.id || c.datasetKey,
          title: c.title || c.datasetKey,
          type: ['bar', 'pie', 'line'].includes(c.type) ? c.type : 'bar',
          xKey,
          yKey,
          data: c.limit ? data.slice(0, Number(c.limit)) : data,
        });
      }
    }
  }

  if (charts.length === 0) {
    charts.push({
      id: 'revenue-by-category',
      title: 'Revenue by Category',
      type: 'bar',
      xKey: 'category',
      yKey: 'revenue',
      data: analytics.revenueByCategory,
    });

    if (wantsLowStock) {
      charts.push({
        id: 'low-stock-products',
        title: 'Top Low-Stock Products (Units Remaining)',
        type: 'bar',
        xKey: 'name',
        yKey: 'stock',
        data: analytics.lowStockItems.slice(0, 5),
      });
    } else if (wantsChannel) {
      charts.push({
        id: 'revenue-by-channel',
        title: 'Revenue by Sales Channel',
        type: 'pie',
        xKey: 'channel',
        yKey: 'revenue',
        data: analytics.revenueByChannel,
      });
    } else if (wantsTrend) {
      charts.push({
        id: 'sales-trend',
        title: 'Daily Revenue Trend',
        type: 'line',
        xKey: 'date',
        yKey: 'revenue',
        data: analytics.salesTrend,
      });
    } else {
      charts.push({
        id: 'revenue-by-channel',
        title: 'Revenue Share by Channel',
        type: 'pie',
        xKey: 'channel',
        yKey: 'revenue',
        data: analytics.revenueByChannel,
      });
    }

    if (!wantsLowStock) {
      charts.push({
        id: 'top-low-stock',
        title: 'Top 5 Low-Stock SKUs',
        type: 'bar',
        xKey: 'name',
        yKey: 'stock',
        data: analytics.lowStockItems.slice(0, 5),
      });
    }

    if (!wantsTrend) {
      charts.push({
        id: 'sales-trend',
        title: 'Revenue Trend (14 Days)',
        type: 'line',
        xKey: 'date',
        yKey: 'revenue',
        data: analytics.salesTrend,
      });
    }
  }

  const topCat = [...analytics.revenueByCategory].sort((a, b) => b.revenue - a.revenue)[0];
  const lowestItem = analytics.lowStockItems[0];

  const insights =
    llmLayout?.insights && Array.isArray(llmLayout.insights) && llmLayout.insights.length > 0
      ? llmLayout.insights
      : [
          topCat
            ? `${topCat.category} leads revenue at $${topCat.revenue.toLocaleString()} across ${topCat.units} units.`
            : 'Category sales data synchronized.',
          lowestItem
            ? `Immediate restock priority: ${lowestItem.sku} (${lowestItem.name}) has ${lowestItem.stock} units remaining (threshold ${lowestItem.lowStockThreshold}).`
            : 'All SKUs are above low-stock thresholds.',
          `Total inventory stands at ${analytics.kpis.totalUnitsInStock.toLocaleString()} units across ${analytics.kpis.totalSkus} SKUs.`,
        ];

  return {
    title: llmLayout?.title || 'Dynamic Operations Dashboard',
    subtitle: llmLayout?.subtitle || 'Grounded in live PostgreSQL / Prisma inventory & sales metrics',
    kpis: defaultKpis,
    charts,
    insights,
    lowStockTable: analytics.lowStockItems.slice(0, 5),
  };
}

async function selectDashboardLayoutWithGemini(ai, prompt, analytics) {
  try {
    const layoutResponse = await ai.models.generateContent({
      model: env.geminiModel,
      contents: `User request: "${prompt}"\n\nPre-computed analytics datasets available:\n- revenueByCategory (keys: category, revenue, units, orders): ${JSON.stringify(analytics.revenueByCategory)}\n- revenueByChannel (keys: channel, revenue, units, orders): ${JSON.stringify(analytics.revenueByChannel)}\n- salesTrend (keys: date, revenue, units): ${JSON.stringify(analytics.salesTrend)}\n- topProducts (keys: sku, name, revenue, unitsSold, stock): ${JSON.stringify(analytics.topProducts)}\n- lowStockItems (keys: sku, name, stock, lowStockThreshold): ${JSON.stringify(analytics.lowStockItems)}\n\nSelect the best title, subtitle, 2-4 charts referencing ONLY those exact datasetKeys and xKey/yKey names, and 3 concise insights citing ONLY the exact numbers provided above.`,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            subtitle: { type: Type.STRING },
            charts: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  id: { type: Type.STRING },
                  title: { type: Type.STRING },
                  type: { type: Type.STRING },
                  datasetKey: { type: Type.STRING },
                  xKey: { type: Type.STRING },
                  yKey: { type: Type.STRING },
                  limit: { type: Type.INTEGER },
                },
                required: ['title', 'type', 'datasetKey', 'xKey', 'yKey'],
              },
            },
            insights: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
          },
          required: ['title', 'charts', 'insights'],
        },
        temperature: 0.1,
      },
    });
    return JSON.parse(layoutResponse.text || '{}');
  } catch (err) {
    console.warn('Gemini dashboard layout fallback:', err?.message || err);
    return null;
  }
}

export async function processAiCommand({ prompt, user }) {
  cleanupExpiredConfirmations();
  const cleanPrompt = String(prompt || '').trim();
  if (!cleanPrompt) {
    throw new AppError(400, 'Prompt cannot be empty');
  }

  const products = await listProducts();
  const catalogContext = products.map((p) => ({
    sku: p.sku,
    name: p.name,
    category: p.category,
    price: p.price,
    stock: p.stock,
    lowStockThreshold: p.lowStockThreshold,
    status: p.status,
  }));

  let selectedCall = null;
  let aiText = null;
  let provider = 'local-fallback';
  let aiClient = null;

  if (env.geminiApiKey) {
    try {
      aiClient = new GoogleGenAI({ apiKey: env.geminiApiKey });
      const response = await aiClient.models.generateContent({
        model: env.geminiModel,
        contents: `Live Inventory Context:\n${JSON.stringify(catalogContext)}\n\nAdmin User Prompt: ${cleanPrompt}`,
        config: {
          systemInstruction:
            'You are the Nike D2C Operations AI Assistant. Map user commands to the most appropriate function tool using exact SKU codes from the live inventory context. Never invent SKUs when matching existing products.',
          tools: [{ functionDeclarations: FUNCTION_DECLARATIONS }],
          temperature: 0.1,
        },
      });
      provider = 'gemini';
      if (response.functionCalls && response.functionCalls.length > 0) {
        const fc = response.functionCalls[0];
        selectedCall = { name: fc.name, args: fc.args || {} };
      } else {
        aiText = response.text || null;
      }
    } catch (err) {
      console.warn('Gemini API error, using deterministic fallback router:', err?.message || err);
    }
  }

  if (!selectedCall && !aiText) {
    selectedCall = parseFallbackIntent(cleanPrompt, products);
  }

  if (!selectedCall) {
    return {
      status: 'INFO',
      provider,
      message:
        aiText ||
        'Could not map prompt to an inventory action. Try e.g. "Add 40 units to Air Force 1", "Delete SKU NK-019", "Export low stock items to CSV", or "Generate a dashboard showing revenue by category".',
    };
  }

  const toolName = selectedCall.name;
  const args = selectedCall.args || {};
  const requiredPerm = AI_TOOL_PERMISSION[toolName];

  // RBAC Gate BEFORE any mutation or preview
  if (requiredPerm && !hasPermission(user.role, requiredPerm)) {
    await recordAudit({
      actorType: 'AI_PROMPT',
      actorIdentifier: user.email,
      action: `AI:${toolName}`,
      targetSku: args.sku ? String(args.sku).toUpperCase() : null,
      status: 'DENIED',
      details: `Role ${user.role} lacks ${requiredPerm} for prompt "${cleanPrompt}"`,
    });

    return {
      status: 'FORBIDDEN',
      httpStatus: 403,
      provider,
      action: toolName,
      message: `Role ${user.role} is not permitted to execute ${toolName}`,
    };
  }

  // Option B: Human-in-the-Loop Confirmation for Destructive/Write Actions
  if (['update_product_stock', 'create_product', 'delete_product'].includes(toolName)) {
    const confirmationId = crypto.randomUUID();
    let preview = {};
    let summary = '';

    if (toolName === 'update_product_stock') {
      const sku = String(args.sku || '').toUpperCase();
      const target = products.find((p) => p.sku.toUpperCase() === sku);
      if (!target) {
        throw new AppError(404, `SKU ${sku} was not found in inventory`);
      }
      const mode = args.mode === 'absolute' ? 'absolute' : 'delta';
      const val = Number(args.deltaOrAbsolute);
      const nextStock = mode === 'absolute' ? val : target.stock + val;
      if (nextStock < 0) {
        throw new AppError(400, `Resulting stock for ${sku} cannot be negative (${nextStock})`);
      }
      summary = `Update stock for ${target.sku} (${target.name}): ${target.stock} -> ${nextStock} units`;
      preview = {
        sku: target.sku,
        name: target.name,
        category: target.category,
        currentStock: target.stock,
        proposedStock: nextStock,
        mode,
        deltaOrAbsolute: val,
      };
    } else if (toolName === 'create_product') {
      const sku = String(args.sku || '').toUpperCase();
      summary = `Create new SKU ${sku} (${args.name}) in ${args.category} at $${args.price} with ${args.stock} units`;
      preview = {
        sku,
        name: args.name,
        category: args.category,
        price: Number(args.price),
        stock: Number(args.stock),
      };
    } else if (toolName === 'delete_product') {
      const sku = String(args.sku || '').toUpperCase();
      const target = products.find((p) => p.sku.toUpperCase() === sku);
      if (!target) {
        throw new AppError(404, `SKU ${sku} was not found in inventory`);
      }
      summary = `Permanently delete SKU ${target.sku} (${target.name})?`;
      preview = {
        sku: target.sku,
        name: target.name,
        category: target.category,
        currentStock: target.stock,
        price: target.price,
        destructive: true,
      };
    }

    pendingConfirmations.set(confirmationId, {
      confirmationId,
      userId: user.userId,
      email: user.email,
      role: user.role,
      toolName,
      args,
      summary,
      preview,
      prompt: cleanPrompt,
      expiresAt: Date.now() + CONFIRMATION_TTL_MS,
    });

    return {
      status: 'CONFIRMATION_REQUIRED',
      provider,
      confirmationId,
      action: toolName,
      summary,
      preview,
    };
  }

  // Immediate Read / File / Dashboard Actions
  if (toolName === 'trigger_export') {
    await recordAudit({
      actorType: 'AI_PROMPT',
      actorIdentifier: user.email,
      action: 'AI:trigger_export',
      status: 'SUCCESS',
      details: `${args.dataset || 'inventory'} (${args.filter || 'all'}) as ${args.format || 'csv'}`,
    });
    return {
      status: 'EXECUTED',
      provider,
      action: 'EXPORT_FILE',
      message: `Exporting ${args.dataset || 'inventory'} (${args.filter || 'all'}) as .${args.format || 'csv'}`,
      payload: {
        dataset: args.dataset === 'sales' ? 'sales' : 'inventory',
        filter: args.filter === 'low_stock' ? 'low_stock' : 'all',
        format: args.format === 'xlsx' ? 'xlsx' : 'csv',
      },
    };
  }

  if (toolName === 'open_upload_modal') {
    await recordAudit({
      actorType: 'AI_PROMPT',
      actorIdentifier: user.email,
      action: 'AI:open_upload_modal',
      status: 'SUCCESS',
      details: 'Opened bulk spreadsheet upload modal',
    });
    return {
      status: 'EXECUTED',
      provider,
      action: 'OPEN_UPLOAD_MODAL',
      message: 'Opening bulk CSV / XLSX inventory upload modal',
    };
  }

  if (toolName === 'render_dashboard') {
    const analytics = await getAnalyticsSummary();
    const llmLayout = aiClient
      ? await selectDashboardLayoutWithGemini(aiClient, cleanPrompt, analytics)
      : null;
    const dashboard = buildGroundedDashboardConfig(cleanPrompt, analytics, llmLayout);

    await recordAudit({
      actorType: 'AI_PROMPT',
      actorIdentifier: user.email,
      action: 'AI:render_dashboard',
      status: 'SUCCESS',
      details: `Rendered grounded dashboard: ${dashboard.title}`,
    });

    return {
      status: 'EXECUTED',
      provider,
      action: 'RENDER_DASHBOARD',
      message: `Generated dashboard: ${dashboard.title}`,
      dashboard,
    };
  }

  return {
    status: 'INFO',
    provider,
    message: 'Command processed.',
  };
}

export async function confirmAiAction({ confirmationId, user }) {
  cleanupExpiredConfirmations();
  const entry = pendingConfirmations.get(confirmationId);
  if (!entry) {
    throw new AppError(404, 'Confirmation request not found or expired');
  }
  if (entry.userId !== user.userId) {
    throw new AppError(403, 'You can only confirm actions you initiated');
  }

  const requiredPerm = AI_TOOL_PERMISSION[entry.toolName];
  if (requiredPerm && !hasPermission(user.role, requiredPerm)) {
    pendingConfirmations.delete(confirmationId);
    await recordAudit({
      actorType: 'AI_PROMPT',
      actorIdentifier: user.email,
      action: `AI:${entry.toolName}`,
      targetSku: entry.args?.sku || null,
      status: 'DENIED',
      details: `Role ${user.role} lacks ${requiredPerm} at confirmation step`,
    });
    throw new AppError(403, `Role ${user.role} is not permitted to execute ${entry.toolName}`);
  }

  pendingConfirmations.delete(confirmationId);

  let resultProduct = null;
  let message = '';

  if (entry.toolName === 'update_product_stock') {
    const { previousStock, updated } = await updateProductStock(entry.args);
    resultProduct = updated;
    message = `Stock updated for ${updated.sku} (${updated.name}): ${previousStock} -> ${updated.stock}`;
  } else if (entry.toolName === 'create_product') {
    resultProduct = await createProduct(entry.args);
    message = `Created SKU ${resultProduct.sku} (${resultProduct.name})`;
  } else if (entry.toolName === 'delete_product') {
    resultProduct = await deleteProduct(entry.args.sku);
    message = `Deleted SKU ${resultProduct.sku} (${resultProduct.name})`;
  }

  await recordAudit({
    actorType: 'AI_PROMPT',
    actorIdentifier: user.email,
    action: `AI:${entry.toolName}`,
    targetSku: resultProduct?.sku || entry.args?.sku || null,
    status: 'SUCCESS',
    details: message,
  });

  return {
    status: 'EXECUTED',
    action: entry.toolName,
    message,
    product: resultProduct,
  };
}

export function cancelAiAction({ confirmationId, user }) {
  const entry = pendingConfirmations.get(confirmationId);
  if (entry && entry.userId === user.userId) {
    pendingConfirmations.delete(confirmationId);
  }
  return { status: 'CANCELLED', confirmationId };
}
