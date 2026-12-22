import { PgBoss } from 'pg-boss';
import { env } from '../config/env.js';
import { logger } from '../lib/logger.js';
import { JOBS, type CleanupObjectsJob, type ValidateImageJob } from './jobs.js';

let boss: PgBoss | null = null;
let starting: Promise<PgBoss> | null = null;

/**
 * Lazily start a single pg-boss instance for this process. pg-boss keeps its tables in
 * its own `pgboss` schema inside the same Postgres database.
 */
export async function getBoss(): Promise<PgBoss> {
  if (boss) return boss;
  if (starting) return starting;
  starting = (async () => {
    const instance = new PgBoss({
      connectionString: env.DATABASE_URL,
      schema: 'pgboss',
    });
    instance.on('error', (err: unknown) => logger.error({ err }, 'pg-boss error'));
    await instance.start();
    // createQueue is idempotent; options are inherited by every job in the queue.
    await instance.createQueue(JOBS.validateImage, {
      retryLimit: env.JOB_RETRY_LIMIT,
      retryDelay: 5,
      retryBackoff: true,
      expireInSeconds: 15 * 60,
      deleteAfterSeconds: 7 * 24 * 3600,
    });
    await instance.createQueue(JOBS.cleanupObjects, {
      retryLimit: 5,
      retryDelay: 30,
      retryBackoff: true,
      deleteAfterSeconds: 24 * 3600,
    });
    boss = instance;
    return instance;
  })();
  return starting;
}

export async function enqueueValidation(imageId: string): Promise<void> {
  const b = await getBoss();
  const payload: ValidateImageJob = { imageId };
  // singletonKey: at most one queued/active validation per image at a time.
  await b.send(JOBS.validateImage, payload, { singletonKey: imageId });
}

export async function enqueueCleanup(keys: string[]): Promise<void> {
  if (keys.length === 0) return;
  const b = await getBoss();
  const payload: CleanupObjectsJob = { keys };
  await b.send(JOBS.cleanupObjects, payload);
}

export async function stopBoss(): Promise<void> {
  if (!boss) return;
  await boss.stop({ graceful: true, timeout: 10_000, close: true });
  boss = null;
  starting = null;
}
