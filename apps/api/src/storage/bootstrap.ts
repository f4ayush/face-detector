import { CreateBucketCommand, HeadBucketCommand } from '@aws-sdk/client-s3';
import { env } from '../config/env.js';
import { logger } from '../lib/logger.js';
import { s3 } from './s3.client.js';

/**
 * Make sure the bucket exists. Lets `docker compose up` + `npm run dev` work with no
 * manual storage setup; on real AWS the bucket is normally pre-provisioned and this is a
 * cheap HEAD request.
 */
export async function ensureBucket(): Promise<void> {
  try {
    await s3.send(new HeadBucketCommand({ Bucket: env.S3_BUCKET }));
    return;
  } catch (err) {
    const status = (err as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
    if (status !== 404 && (err as { name?: string }).name !== 'NotFound') throw err;
  }
  logger.info({ bucket: env.S3_BUCKET }, 'creating storage bucket');
  await s3.send(new CreateBucketCommand({ Bucket: env.S3_BUCKET }));
}
