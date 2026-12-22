import { PrismaClient } from '@prisma/client';
import { isProduction } from '../config/env.js';

/**
 * Single Prisma client per process. Prisma manages its own connection pool; the API and
 * the worker each run one instance.
 */
export const prisma = new PrismaClient({
  log: isProduction ? ['error'] : ['warn', 'error'],
});

export type { Prisma } from '@prisma/client';
