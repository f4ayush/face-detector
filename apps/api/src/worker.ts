import { env } from './config/env.js';
import { prisma } from './db/prisma.js';
import { logger } from './lib/logger.js';
import { getFaceApi } from './processing/faceDetector.js';
import { markFailed, processImage } from './processing/pipeline.js';
import type { Job } from 'pg-boss';
import { getBoss, stopBoss } from './queue/boss.js';
import { JOBS, type CleanupObjectsJob, type ValidateImageJob } from './queue/jobs.js';
import { ensureBucket } from './storage/bootstrap.js';
import { deleteObjects } from './storage/storage.service.js';

/**
 * Background worker. Runs as its own process so it scales independently of the API: add
 * replicas (or raise WORKER_CONCURRENCY) when the queue backs up.
 */
async function main(): Promise<void> {
  await ensureBucket();
  // Load TF + model weights up front so the first job isn't slow.
  await getFaceApi();
  const boss = await getBoss();

  await boss.work(
    JOBS.validateImage,
    { localConcurrency: env.WORKER_CONCURRENCY, batchSize: 1, pollingIntervalSeconds: 1 },
    async ([job]: Job<ValidateImageJob>[]) => {
      if (!job) return;
      const { imageId } = job.data;
      const attempt = job.retryCount + 1;
      const log = logger.child({ jobId: job.id, imageId, attempt });
      try {
        await processImage(imageId, attempt);
      } catch (err) {
        log.error({ err }, 'validation job failed');
        if (job.retryCount >= env.JOB_RETRY_LIMIT) {
          await markFailed(imageId, err);
        }
        throw err; // let pg-boss schedule the retry
      }
    },
  );

  await boss.work(
    JOBS.cleanupObjects,
    { batchSize: 1 },
    async ([job]: Job<CleanupObjectsJob>[]) => {
      if (!job) return;
      await deleteObjects(job.data.keys);
      logger.debug({ keys: job.data.keys.length }, 'storage objects deleted');
    },
  );

  logger.info({ concurrency: env.WORKER_CONCURRENCY }, 'worker started');

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'shutting down worker');
    await Promise.allSettled([stopBoss(), prisma.$disconnect()]);
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  logger.fatal({ err }, 'worker failed to start');
  process.exit(1);
});
