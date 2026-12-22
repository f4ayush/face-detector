import type { BatchEvent } from '@photo-validator/shared';
import { prisma } from '../db/prisma.js';
import { logger } from '../lib/logger.js';

export const BATCH_EVENTS_CHANNEL = 'batch_events';

/**
 * Publish a batch event through Postgres NOTIFY. Every API replica LISTENs on the same
 * channel, so SSE clients get updates no matter which worker/API instance produced them.
 */
export async function publishBatchEvent(event: BatchEvent): Promise<void> {
  try {
    const payload = JSON.stringify(event);
    await prisma.$executeRaw`SELECT pg_notify(${BATCH_EVENTS_CHANNEL}, ${payload})`;
  } catch (err) {
    // Realtime is best-effort; the client falls back to polling.
    logger.warn({ err, event }, 'failed to publish batch event');
  }
}
