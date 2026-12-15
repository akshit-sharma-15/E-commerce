import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

export function hashApiKey(rawKey) {
  return crypto.createHash('sha256').update(rawKey).digest('hex');
}

const DEMO_USERS = [
  {
    email: 'admin@nike-admin.com',
    name: 'Alex Rivera (Admin)',
    role: 'ADMIN',
    password: 'nike-admin-demo-password',
  },
  {
    email: 'manager@nike-admin.com',
    name: 'Jordan Chen (Inventory Manager)',
    role: 'MANAGER',
    password: 'nike-manager-demo-password',
  },
  {
    email: 'analyst@nike-admin.com',
    name: 'Taylor Brooks (Analyst)',
    role: 'ANALYST',
    password: 'nike-analyst-demo-password',
  },
];

const PRODUCTS = [
  { sku: 'NK-001', name: "Air Force 1 '07", category: 'Footwear', price: 115.0, stock: 58, lowStockThreshold: 15, status: 'ACTIVE' },
  { sku: 'NK-002', name: 'Air Max 90', category: 'Footwear', price: 130.0, stock: 9, lowStockThreshold: 15, status: 'ACTIVE' },
  { sku: 'NK-003', name: 'Nike Pegasus 41', category: 'Footwear', price: 140.0, stock: 42, lowStockThreshold: 15, status: 'ACTIVE' },
  { sku: 'NK-004', name: 'Nike Dunk Low Retro', category: 'Footwear', price: 115.0, stock: 11, lowStockThreshold: 15, status: 'ACTIVE' },
  { sku: 'NK-005', name: 'Air Jordan 1 Mid', category: 'Footwear', price: 125.0, stock: 0, lowStockThreshold: 10, status: 'OUT_OF_STOCK' },
  { sku: 'NK-006', name: 'Nike Vaporfly 3', category: 'Footwear', price: 260.0, stock: 6, lowStockThreshold: 10, status: 'ACTIVE' },
  { sku: 'NK-007', name: 'Nike Vomero 17', category: 'Footwear', price: 160.0, stock: 27, lowStockThreshold: 12, status: 'ACTIVE' },
  { sku: 'NK-008', name: 'Nike Metcon 9', category: 'Footwear', price: 150.0, stock: 33, lowStockThreshold: 12, status: 'ACTIVE' },
  { sku: 'NK-009', name: 'Tech Fleece Windrunner Hoodie', category: 'Apparel', price: 145.0, stock: 18, lowStockThreshold: 15, status: 'ACTIVE' },
  { sku: 'NK-010', name: 'Nike Club Fleece Crewneck', category: 'Apparel', price: 65.0, stock: 74, lowStockThreshold: 20, status: 'ACTIVE' },
  { sku: 'NK-011', name: 'Dri-FIT Miler Running Tee', category: 'Apparel', price: 40.0, stock: 8, lowStockThreshold: 20, status: 'ACTIVE' },
  { sku: 'NK-012', name: 'Nike Pro 365 Leggings', category: 'Apparel', price: 55.0, stock: 31, lowStockThreshold: 15, status: 'ACTIVE' },
  { sku: 'NK-013', name: 'ACG Storm-FIT Cascade Jacket', category: 'Apparel', price: 220.0, stock: 5, lowStockThreshold: 8, status: 'ACTIVE' },
  { sku: 'NK-014', name: 'Nike Sportswear Phoenix Fleece Pants', category: 'Apparel', price: 75.0, stock: 22, lowStockThreshold: 15, status: 'DRAFT' },
  { sku: 'NK-015', name: 'Nike Solo Swoosh Satin Bomber', category: 'Apparel', price: 195.0, stock: 14, lowStockThreshold: 10, status: 'ACTIVE' },
  { sku: 'NK-016', name: 'Nike Heritage86 Cap', category: 'Accessories', price: 28.0, stock: 95, lowStockThreshold: 25, status: 'ACTIVE' },
  { sku: 'NK-017', name: 'Nike Brasilia 9.5 Training Duffel', category: 'Accessories', price: 48.0, stock: 12, lowStockThreshold: 15, status: 'ACTIVE' },
  { sku: 'NK-018', name: 'Nike Elite Crew Basketball Socks', category: 'Accessories', price: 18.0, stock: 140, lowStockThreshold: 30, status: 'ACTIVE' },
  { sku: 'NK-019', name: 'Nike Elemental Backpack (21L)', category: 'Accessories', price: 42.0, stock: 7, lowStockThreshold: 15, status: 'ACTIVE' },
  { sku: 'NK-020', name: 'Nike HyperCharge Shaker Bottle', category: 'Accessories', price: 24.0, stock: 0, lowStockThreshold: 20, status: 'OUT_OF_STOCK' },
];

const AGENT_KEYS = [
  {
    name: 'Inventory Automation Agent (Manager)',
    rawKey: 'nk_agent_mgr_demo_9f4b2a1c8e7d6031',
    role: 'agent_manager',
  },
  {
    name: 'Reporting & Analytics Agent (Read-Only)',
    rawKey: 'nk_agent_ro_demo_3c8e1d5a7b9f4206',
    role: 'agent_readonly',
  },
];

const CHANNELS = ['D2C_WEB', 'NIKE_APP', 'WHOLESALE'];

async function main() {
  console.log('Seeding Nike Agentic Admin database...');

  for (const u of DEMO_USERS) {
    const passwordHash = await bcrypt.hash(u.password, 10);
    await prisma.user.upsert({
      where: { email: u.email },
      update: { name: u.name, role: u.role, passwordHash },
      create: { email: u.email, name: u.name, role: u.role, passwordHash },
    });
  }

  const productMap = new Map();
  for (const p of PRODUCTS) {
    const record = await prisma.product.upsert({
      where: { sku: p.sku },
      update: {
        name: p.name,
        category: p.category,
        price: p.price,
        stock: p.stock,
        lowStockThreshold: p.lowStockThreshold,
        status: p.status,
      },
      create: p,
    });
    productMap.set(p.sku, record);
  }

  // Deterministic 30 sample sales records spanning the last 14 days
  const now = Date.now();
  const saleSpecs = [
    ['ORD-9001', 'NK-001', 4, 'D2C_WEB', 13],
    ['ORD-9002', 'NK-003', 2, 'NIKE_APP', 13],
    ['ORD-9003', 'NK-009', 3, 'D2C_WEB', 12],
    ['ORD-9004', 'NK-016', 10, 'WHOLESALE', 12],
    ['ORD-9005', 'NK-006', 1, 'NIKE_APP', 11],
    ['ORD-9006', 'NK-004', 5, 'D2C_WEB', 11],
    ['ORD-9007', 'NK-010', 6, 'WHOLESALE', 10],
    ['ORD-9008', 'NK-002', 3, 'NIKE_APP', 10],
    ['ORD-9009', 'NK-018', 15, 'WHOLESALE', 9],
    ['ORD-9010', 'NK-007', 2, 'D2C_WEB', 9],
    ['ORD-9011', 'NK-013', 2, 'NIKE_APP', 8],
    ['ORD-9012', 'NK-001', 6, 'WHOLESALE', 8],
    ['ORD-9013', 'NK-011', 5, 'D2C_WEB', 7],
    ['ORD-9014', 'NK-008', 3, 'NIKE_APP', 7],
    ['ORD-9015', 'NK-017', 4, 'D2C_WEB', 6],
    ['ORD-9016', 'NK-012', 4, 'NIKE_APP', 6],
    ['ORD-9017', 'NK-003', 8, 'WHOLESALE', 5],
    ['ORD-9018', 'NK-015', 2, 'D2C_WEB', 5],
    ['ORD-9019', 'NK-004', 4, 'NIKE_APP', 4],
    ['ORD-9020', 'NK-019', 6, 'D2C_WEB', 4],
    ['ORD-9021', 'NK-006', 2, 'NIKE_APP', 3],
    ['ORD-9022', 'NK-009', 5, 'WHOLESALE', 3],
    ['ORD-9023', 'NK-001', 3, 'NIKE_APP', 2],
    ['ORD-9024', 'NK-002', 2, 'D2C_WEB', 2],
    ['ORD-9025', 'NK-010', 4, 'D2C_WEB', 2],
    ['ORD-9026', 'NK-007', 3, 'NIKE_APP', 1],
    ['ORD-9027', 'NK-013', 1, 'D2C_WEB', 1],
    ['ORD-9028', 'NK-016', 8, 'WHOLESALE', 1],
    ['ORD-9029', 'NK-008', 4, 'D2C_WEB', 0],
    ['ORD-9030', 'NK-001', 5, 'NIKE_APP', 0],
  ];

  for (let i = 0; i < saleSpecs.length; i++) {
    const [orderCode, sku, quantity, channel, daysAgo] = saleSpecs[i];
    const product = productMap.get(sku);
    if (!product) continue;
    const totalAmount = Number((product.price * quantity).toFixed(2));
    const soldAt = new Date(now - daysAgo * 24 * 60 * 60 * 1000 - (i % 6) * 3600 * 1000);
    await prisma.sale.upsert({
      where: { orderCode },
      update: {
        productId: product.id,
        quantity,
        totalAmount,
        channel: CHANNELS.includes(channel) ? channel : 'D2C_WEB',
        soldAt,
      },
      create: {
        orderCode,
        productId: product.id,
        quantity,
        totalAmount,
        channel: CHANNELS.includes(channel) ? channel : 'D2C_WEB',
        soldAt,
      },
    });
  }

  for (const k of AGENT_KEYS) {
    const keyHash = hashApiKey(k.rawKey);
    const keyPrefix = k.rawKey.slice(0, 16);
    await prisma.agentKey.upsert({
      where: { keyHash },
      update: {
        name: k.name,
        keyPrefix,
        demoKey: k.rawKey,
        role: k.role,
        isActive: true,
      },
      create: {
        name: k.name,
        keyPrefix,
        keyHash,
        demoKey: k.rawKey,
        role: k.role,
        isActive: true,
      },
    });
  }

  console.log('Seed complete: 3 users, 20 products (NK-001..NK-020), 30 sales, 2 agent keys.');
}

main()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
