import { PrismaClient } from '@prisma/client';

const TRANSIENT_CODES = new Set(['P1001', 'P1002', 'P1008', 'P1017', 'P2024']);

export function isTransientPrismaError(err) {
  if (!err) return false;
  if (TRANSIENT_CODES.has(err.code)) return true;
  const msg = String(err.message || '');
  return (
    msg.includes("Can't reach database server") ||
    msg.includes('Server has closed the connection') ||
    msg.includes('Connection terminated unexpectedly') ||
    msg.includes('ECONNRESET') ||
    msg.includes('ETIMEDOUT') ||
    msg.includes('Timed out fetching a new connection')
  );
}

function createResilientPrismaClient() {
  const base = new PrismaClient({
    log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });

  return base.$extends({
    query: {
      $allModels: {
        async $allOperations({ args, query }) {
          const delays = [350, 900, 1800];
          let lastError;
          for (let attempt = 0; attempt <= delays.length; attempt++) {
            try {
              return await query(args);
            } catch (err) {
              lastError = err;
              if (!isTransientPrismaError(err) || attempt === delays.length) {
                throw err;
              }
              await new Promise((r) => setTimeout(r, delays[attempt]));
            }
          }
          throw lastError;
        },
      },
    },
  });
}

const globalForPrisma = globalThis;

export const prisma = globalForPrisma.__nikePrisma ?? createResilientPrismaClient();

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.__nikePrisma = prisma;
}
