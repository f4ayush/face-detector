import { S3Client } from '@aws-sdk/client-s3';
import { env } from '../config/env.js';

/**
 * One S3 client for the process. With S3_ENDPOINT set this talks to MinIO (or R2, etc.);
 * leave it empty for real AWS S3.
 */
export const s3 = new S3Client({
  region: env.S3_REGION,
  endpoint: env.S3_ENDPOINT || undefined,
  forcePathStyle: env.S3_FORCE_PATH_STYLE,
  credentials: {
    accessKeyId: env.S3_ACCESS_KEY_ID,
    secretAccessKey: env.S3_SECRET_ACCESS_KEY,
  },
});
